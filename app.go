package family

import (
	"context"
	"errors"
	"family/backend"
	"family/cfg"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/joho/godotenv"
	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

var Info vbolt.Info

const (
	// Keep request headers bounded and short-lived without imposing a global
	// timeout on photo uploads or long-running WebSocket connections.
	//
	// ReadTimeout and WriteTimeout are deliberately absent. Both would apply to
	// hijacked WebSocket connections, which coder/websocket does not clear the
	// deadlines on, and neither could be sized for a 1 KiB login and a 512 MiB
	// import at once. Per-route deadlines live in backend/request_timeouts.go.
	serverReadHeaderTimeout = 10 * time.Second
	serverIdleTimeout       = 2 * time.Minute
	serverMaxHeaderBytes    = 1 << 20 // 1 MiB
	serverShutdownTimeout   = 30 * time.Second
)

// NewHTTPServer applies the shared HTTP transport limits used by local and
// release servers. Handler-specific limits remain responsible for request
// bodies because uploads and JSON calls have different requirements.
func NewHTTPServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: serverReadHeaderTimeout,
		IdleTimeout:       serverIdleTimeout,
		MaxHeaderBytes:    serverMaxHeaderBytes,
	}
}

// RunHTTPServer serves requests until the context is canceled, then takes the
// process down in the order the pieces depend on each other:
//
//  1. Chat connections are closed with a Going Away frame. This has to come
//     first: an upgraded WebSocket has hijacked its connection, and
//     http.Server.Shutdown neither tracks nor waits for those, so anything left
//     open here is severed without warning when the process exits.
//  2. The HTTP server drains. No new requests are accepted; in-flight ones
//     finish. Once this returns, nothing can queue new background work.
//  3. The background workers stop, finishing what they had already accepted.
//
// Callers should derive ctx with signal.NotifyContext for SIGINT and SIGTERM.
// An error means the server itself failed; a worker that ran out of drain
// budget is logged rather than returned, because the process still exited
// having done everything it could.
func RunHTTPServer(ctx context.Context, server *http.Server) error {
	serveErr := make(chan error, 1)
	go func() {
		serveErr <- server.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		// The listener died on its own — a port taken, a file descriptor
		// exhausted. Nothing was signalled, so the workers still need stopping
		// before the caller exits nonzero.
		backend.ShutdownWorkers(context.Background())
		return err
	case <-ctx.Done():
	}

	backend.ShutdownChatConnections(context.Background())

	shutdownCtx, cancel := context.WithTimeout(context.Background(), serverShutdownTimeout)
	defer cancel()
	shutdownErr := server.Shutdown(shutdownCtx)

	backend.ShutdownWorkers(context.Background())

	if shutdownErr != nil {
		return shutdownErr
	}

	err := <-serveErr
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func OpenDB(dbpath string) *vbolt.DB {
	dbConnection := vbolt.Open(dbpath)
	vbolt.InitBuckets(dbConnection, &cfg.Info)

	// Migration: one FamilyMembership row per user, mirroring User.FamilyId.
	vbolt.ApplyDBProcess(dbConnection, "2026-0804-backfill-family-membership", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.BackfillFamilyMemberships(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: one PersonFamily roster row per person, mirroring
	// Person.FamilyId and Person.Type. Stage 4 of the multi-family plan
	// (docs/multi-family-plan.md) — this table is what GetFamilyPeople reads,
	// so it must be populated before rosters resolve.
	vbolt.ApplyDBProcess(dbConnection, "2026-0804-backfill-person-family", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.BackfillPersonFamilies(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: link each user to the person record that represents them, so
	// relationship labels have a subject to be phrased against.
	vbolt.ApplyDBProcess(dbConnection, "2026-0829-backfill-user-person-id", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.BackfillUserPersonIds(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: date-ordered photo indexes, which ListFamilyPhotos pages over.
	vbolt.ApplyDBProcess(dbConnection, "2026-0925-index-photo-dates", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.RebuildImageIndexes(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: moments are searched by scanning them, so the old word index
	// is dead weight.
	vbolt.ApplyDBProcess(dbConnection, "2026-1014-drop-milestone-search-index", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.DropMilestoneSearchIndex(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: photo text search finds its matches in the photo word index.
	vbolt.ApplyDBProcess(dbConnection, "2026-1015-index-photo-words", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.RebuildImageIndexes(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: membership rows are the only authority, so every user needs a
	// row for their primary family before the User.FamilyId fallback is gone.
	vbolt.ApplyDBProcess(dbConnection, "2026-0930-ensure-primary-memberships", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.BackfillFamilyMemberships(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: record dates become exact calendar days and photo dates
	// UTC-labelled wall-clock times (docs/reviews/date-timezone-audit.md).
	vbolt.ApplyDBProcess(dbConnection, "2026-1005-normalize-record-dates", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			backend.NormalizeStoredRecordDates(tx)
			vbolt.TxCommit(tx)
		})
	})

	// Migration: every moment and photo gets an exact-day RecordTime with
	// legacy provenance.
	vbolt.ApplyDBProcess(dbConnection, "2026-1102-backfill-record-times", func() {
		vbolt.WithWriteTx(dbConnection, func(tx *vbolt.Tx) {
			milestones, images := backend.BackfillRecordTimes(tx)
			log.Printf("Backfilled record times: %d moments, %d photos", milestones, images)
			vbolt.TxCommit(tx)
		})
	})

	return dbConnection
}

// readinessHandler verifies that the application's durable dependencies are
// usable. Unlike /healthz, this endpoint can be removed from a load balancer
// while the process remains alive and able to recover.
func readinessHandler(db *vbolt.DB, staticDir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")

		if db == nil {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		tx, err := db.Begin(false)
		if err != nil {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		_ = tx.Rollback()

		probe, err := os.CreateTemp(filepath.Clean(staticDir), ".ready-*")
		if err != nil {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		probePath := probe.Name()
		if err := probe.Close(); err != nil {
			_ = os.Remove(probePath)
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		if err := os.Remove(probePath); err != nil {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}

		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}
}

func MakeApplication() *vbeam.Application {
	// Load environment variables from .env file
	var err error
	if cfg.IsRelease {
		err = godotenv.Load("/srv/apps/family/shared/.env")
	} else {
		err = godotenv.Load()
	}
	if err != nil {
		log.Printf("Warning: Error loading .env file: %v", err)
	}

	// Initialize rotating file logger only in production
	if cfg.IsRelease {
		backend.InitRotatingLogger()
	}

	backend.EnforceProductionConfig(cfg.DBPath, cfg.StaticDir, cfg.LogDir)

	// Log application startup. The version is read from cfg rather than written
	// here, so the log line and the diagnostics view cannot disagree about what
	// is running; commit and build time are stamped in by the linker.
	build := cfg.Build()
	backend.LogInfo(backend.LogCategorySystem, "Family Record application starting", map[string]interface{}{
		"version":   build.Version,
		"commit":    build.Commit,
		"buildTime": build.BuildTime,
		"release":   build.Release,
		"dbPath":    cfg.DBPath,
		"staticDir": cfg.StaticDir,
	})

	db := OpenDB(cfg.DBPath)
	var app = vbeam.NewApplication("Family Record", db)

	backend.SetupAuth(app)
	if cfg.EnableVideo {
		backend.InitializeMediaStore()
	}
	backend.RegisterUserMethods(app)
	backend.RegisterAccountHandlers(app)
	backend.RegisterMembershipMethods(app)
	backend.RegisterPasswordResetMethods(app)
	backend.RegisterFamilyLinkMethods(app)
	backend.RegisterPersonMethods(app)
	backend.RegisterRelationMethods(app)
	backend.RegisterGrowthMethods(app)
	backend.RegisterMilestoneMethods(app)
	backend.RegisterInterviewQuestionMethods(app)
	backend.RegisterInterviewMethods(app)
	backend.RegisterInterviewViewMethods(app)
	backend.RegisterInterviewImportMethods(app)
	backend.RegisterActivityMethods(app)
	backend.RegisterActivityResultMethods(app)
	backend.RegisterActivityMutationMethods(app)
	backend.RegisterActivityViewMethods(app)
	backend.RegisterActivityPhotoMethods(app)
	backend.RegisterRecapLinkMethods(app)
	backend.RegisterFamilyPageMethods(app)
	backend.RegisterTagMethods(app)
	backend.RegisterChatMethods(app)
	backend.RegisterPhotoMethods(app)
	backend.RegisterMediaHandlers(app)
	backend.RegisterVideoUploadMethods(app)
	backend.RegisterVideoTranscriptMethods(app)
	backend.RegisterFaceMethods(app)
	backend.RegisterPlaceMethods(app)
	backend.RegisterSearchMethods(app)
	backend.RegisterTagSuggestionMethods(app)
	backend.RegisterMilestoneAnalysisMethods(app)
	backend.RegisterPersonPhotoInsightMethods(app)
	backend.RegisterDashboardMethods(app)
	backend.RegisterMemoryMethods(app)
	backend.RegisterSameAgeMethods(app)
	backend.RegisterBookMethods(app)
	backend.RegisterVideoClipMethods(app)
	backend.RegisterHighlightMethods(app)
	backend.RegisterImportMethods(app)
	backend.RegisterExportMethods(app)
	backend.RegisterAdminMethods(app)
	backend.RegisterAdminHealthMethods(app)
	backend.RegisterAdminDigestMethods(app)
	backend.RegisterHostMetricsMethods(app)
	backend.RegisterAdminActionMethods(app)
	backend.RegisterAdminMailMethods(app)
	backend.RegisterEmailVerificationMethods(app)
	backend.RegisterDiagnosticsMethods(app)
	backend.RegisterSEOHandlers(app)
	backend.RegisterClientErrorHandlers(app)
	backend.RegisterUniversalLinkHandlers(app)
	backend.RegisterPushNotificationMethods(app)
	backend.RegisterNotificationPreferenceMethods(app)
	backend.RegisterMobileVersionMethods(app)

	app.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("ok"))
	})
	app.HandleFunc("GET /readyz", readinessHandler(app.DB, cfg.StaticDir))
	backend.RegisterBackupHandlers(app)

	// Initialize background photo processing worker
	backend.InitializePhotoWorker(app.DB)

	// Initialize background face analysis worker
	backend.InitializeAnalysisWorker(app.DB)

	// Hashes, quality scores, and places for every photo
	backend.InitializeFeaturesWorker(app.DB)

	// Image embeddings from the vision daemon, when one is configured
	backend.InitializeVisionWorker(app.DB)

	// Upload sessions, expiry sweeps, and retried deletes for stored video
	backend.InitializeVideoUploads(app.DB)
	backend.InitializeVideoWorker(app.DB)
	backend.InitializeVideoAnalysisWorker(app.DB)
	backend.InitializeArchiveImports(app.DB)

	// Content hashes for media stored before images carried one; the family
	// archive import recognises media it already has by them.
	go func() {
		if n := backend.BackfillMediaContentHashes(app.DB); n > 0 {
			log.Printf("Backfilled content hashes for %d photos and videos", n)
		}
	}()

	// Initialize background push notification worker
	backend.InitializePushWorker(100, app.DB) // Queue size of 100 jobs

	// Initialize background outbound mail worker
	backend.InitializeMailWorker(100) // Queue size of 100 messages

	// Periodic health evaluation that emails the admin when something breaks
	backend.InitializeHealthMonitor(app.DB)

	return app
}

// WrapApplication applies the standard middleware chain. Every server that
// serves this application to a network builds its handler here, so a wrapper
// added later cannot end up on one entry point and not another.
//
// Order matters. The correlation id is outermost, so even a request the rate
// limiter refuses can be found in the log by the code its response carried.
// Rate limiting comes next, so a flood is refused before any body is read or
// any handler touches the database. Request deadlines follow — a refused
// request never needed one — and they must be outside the security wrapper,
// which dispatches WebSocket upgrades itself and would otherwise leave those
// connections carrying whatever deadline the last request set. The bearer
// token wrapper is innermost, next to the dispatch it exists to feed: it
// rewrites a header and nothing else, so nothing outside it needs to know.
func WrapApplication(app *vbeam.Application) http.Handler {
	return backend.NewRequestIDWrapper(
		backend.NewRateLimitWrapper(
			backend.NewRequestTimeoutWrapper(
				backend.NewRequestSizeLimitWrapper(
					backend.NewBearerTokenWrapper(
						backend.NewSecurityWrapper(app))))))
}
