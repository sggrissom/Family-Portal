package backend

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sync"
	"time"

	"go.hasen.dev/vbolt"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

var googleIOSClientID string

var googleTokenInfoClient = &http.Client{Timeout: 10 * time.Second}

var oauthConf *oauth2.Config

const (
	googleOAuthCookieName  = "__Host-googleOAuth"
	googleOAuthLifetime    = 10 * time.Minute
	maxGoogleOAuthAttempts = 4096
)

type googleOAuthAttempt struct {
	verifier   string
	inviteCode string
	expiresAt  time.Time
}

var googleOAuthAttempts = struct {
	sync.Mutex
	pending map[string]googleOAuthAttempt
}{pending: make(map[string]googleOAuthAttempt)}

func storeGoogleOAuthAttempt(state string, attempt googleOAuthAttempt, now time.Time) bool {
	googleOAuthAttempts.Lock()
	defer googleOAuthAttempts.Unlock()
	for key, pending := range googleOAuthAttempts.pending {
		if !pending.expiresAt.After(now) {
			delete(googleOAuthAttempts.pending, key)
		}
	}
	if len(googleOAuthAttempts.pending) >= maxGoogleOAuthAttempts {
		return false
	}
	googleOAuthAttempts.pending[state] = attempt
	return true
}

func consumeGoogleOAuthAttempt(r *http.Request) (googleOAuthAttempt, bool) {
	cookie, err := r.Cookie(googleOAuthCookieName)
	state := r.URL.Query().Get("state")
	if err != nil || state == "" {
		return googleOAuthAttempt{}, false
	}
	googleOAuthAttempts.Lock()
	defer googleOAuthAttempts.Unlock()
	attempt, found := googleOAuthAttempts.pending[state]
	if !found || !attempt.expiresAt.After(time.Now()) || subtle.ConstantTimeCompare([]byte(attempt.verifier), []byte(cookie.Value)) != 1 {
		return googleOAuthAttempt{}, false
	}
	delete(googleOAuthAttempts.pending, state)
	return attempt, true
}

func setGoogleOAuthCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     googleOAuthCookieName,
		Value:    value,
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   maxAge,
	})
}

type UserInfo struct {
	Email         string `json:"email"`
	VerifiedEmail bool   `json:"verified_email"`
	Name          string `json:"name"`
	GivenName     string `json:"given_name"`
	FamilyName    string `json:"family_name"`
	Picture       string `json:"picture"`
	Locale        string `json:"locale"`
}

type GoogleTokenLoginRequest struct {
	IDToken string `json:"idToken"`
	// An invite code the app collected before sign-in. Optional.
	FamilyCode string `json:"familyCode"`
}

type GoogleTokenInfo struct {
	Iss           string `json:"iss"`
	Azp           string `json:"azp"`
	Aud           string `json:"aud"`
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified string `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
	GivenName     string `json:"given_name"`
	FamilyName    string `json:"family_name"`
	Iat           string `json:"iat"`
	Exp           string `json:"exp"`
	Alg           string `json:"alg"`
	Kid           string `json:"kid"`
	Typ           string `json:"typ"`
}

func SetupGoogleOAuth() error {
	clientID := os.Getenv("GOOGLE_CLIENT_ID")
	clientSecret := os.Getenv("GOOGLE_CLIENT_SECRET")
	siteRoot := os.Getenv("SITE_ROOT")

	googleIOSClientID = os.Getenv("GOOGLE_IOS_CLIENT_ID")

	if clientID == "" || clientSecret == "" {
		return errors.New("Google OAuth credentials not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET environment variables")
	}

	if siteRoot == "" {
		siteRoot = "http://localhost:8666"
	}

	oauthConf = &oauth2.Config{
		ClientID:     clientID,
		ClientSecret: clientSecret,
		RedirectURL:  siteRoot + "/api/google/callback",
		Scopes: []string{
			"https://www.googleapis.com/auth/userinfo.email",
			"https://www.googleapis.com/auth/userinfo.profile",
		},
		Endpoint: google.Endpoint,
	}

	return nil
}

func googleLoginHandler(w http.ResponseWriter, r *http.Request) {
	if oauthConf == nil {
		http.Error(w, "Google OAuth not configured", http.StatusInternalServerError)
		return
	}

	state, err := generateToken(32)
	if err != nil {
		http.Error(w, "Could not start Google sign-in", http.StatusInternalServerError)
		return
	}
	verifier := oauth2.GenerateVerifier()
	now := time.Now()
	attempt := googleOAuthAttempt{
		verifier:   verifier,
		inviteCode: oauthInviteCodeFromRequest(r),
		expiresAt:  now.Add(googleOAuthLifetime),
	}
	if !storeGoogleOAuthAttempt(state, attempt, now) {
		http.Error(w, "Could not start Google sign-in. Please try again shortly.", http.StatusServiceUnavailable)
		return
	}
	setGoogleOAuthCookie(w, verifier, int(googleOAuthLifetime.Seconds()))
	url := oauthConf.AuthCodeURL(state, oauth2.AccessTypeOffline, oauth2.S256ChallengeOption(verifier))
	http.Redirect(w, r, url, http.StatusTemporaryRedirect)
}

func googleCallbackHandler(w http.ResponseWriter, r *http.Request) {
	if oauthConf == nil {
		http.Error(w, "Google OAuth not configured", http.StatusInternalServerError)
		return
	}

	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	attempt, ok := consumeGoogleOAuthAttempt(r)
	if !ok {
		http.Error(w, "Invalid OAuth state", http.StatusBadRequest)
		return
	}
	setGoogleOAuthCookie(w, "", -1)

	code := r.URL.Query().Get("code")
	if code == "" {
		http.Error(w, "Google sign-in was not completed. Please try again.", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	token, err := oauthConf.Exchange(ctx, code, oauth2.VerifierOption(attempt.verifier))
	if err != nil {
		http.Error(w, "Google sign-in code exchange failed", http.StatusBadGateway)
		return
	}

	client := oauthConf.Client(ctx, token)
	profileRequest, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/oauth2/v2/userinfo", nil)
	if err != nil {
		http.Error(w, "Could not prepare Google profile request", http.StatusInternalServerError)
		return
	}
	resp, err := client.Do(profileRequest)
	if err != nil {
		http.Error(w, fmt.Sprintf("Failed getting user info: %s", err.Error()), http.StatusInternalServerError)
		return
	}
	defer resp.Body.Close()

	var userInfo UserInfo
	if err := json.NewDecoder(resp.Body).Decode(&userInfo); err != nil {
		http.Error(w, fmt.Sprintf("Failed decoding user info: %s", err.Error()), http.StatusInternalServerError)
		return
	}

	var userId int
	vbolt.WithReadTx(appDb, func(readTx *vbolt.Tx) {
		userId = GetUserId(readTx, userInfo.Email)
	})

	if userId > 0 {
		vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
			if userInfo.VerifiedEmail {
				markEmailVerifiedTx(tx, userId)
			}
			joinFamilyByInviteTx(tx, GetUser(tx, userId), attempt.inviteCode)
			vbolt.TxCommit(tx)
		})
		err = authenticateForUser(userId, w)
		if err != nil {
			http.Error(w, fmt.Sprintf("Authentication failed: %s", err.Error()), http.StatusInternalServerError)
			return
		}
	} else {
		createAccountRequest := CreateAccountRequest{
			Name:            userInfo.Name,
			Email:           userInfo.Email,
			Password:        "",
			ConfirmPassword: "",
			FamilyCode:      attempt.inviteCode,
		}

		var user User
		vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
			user = AddUserTx(tx, createAccountRequest, []byte{})
			// Google asserts the address; a confirmation round trip would ask the
			// user to prove something the identity provider already proved.
			if userInfo.VerifiedEmail {
				user = markEmailVerifiedTx(tx, user.Id)
			} else {
				sendVerificationEmailTx(tx, user, time.Now())
			}
			vbolt.TxCommit(tx)
		})

		if user.Id > 0 {
			err = authenticateForUser(user.Id, w)
			if err != nil {
				http.Error(w, fmt.Sprintf("Authentication failed: %s", err.Error()), http.StatusInternalServerError)
				return
			}
		} else {
			http.Error(w, "Failed to create user account", http.StatusInternalServerError)
			return
		}
	}

	http.Redirect(w, r, "/dashboard", http.StatusFound)
}

func authenticateForUser(userId int, w http.ResponseWriter) error {
	var user User
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		user = GetUser(tx, userId)
	})

	if user.Id == 0 {
		return errors.New("user not found")
	}

	_, err := generateAuthJwt(user, w)
	if err != nil {
		return fmt.Errorf("failed to generate auth token: %v", err)
	}

	return nil
}

func verifyGoogleIDToken(idToken string) (*GoogleTokenInfo, error) {
	resp, err := googleTokenInfoClient.Get("https://oauth2.googleapis.com/tokeninfo?id_token=" + idToken)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return nil, fmt.Errorf("failed to verify token: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("token verification failed: %s", string(body))
	}

	var tokenInfo GoogleTokenInfo
	if err := json.NewDecoder(resp.Body).Decode(&tokenInfo); err != nil {
		return nil, fmt.Errorf("failed to decode token info: %v", err)
	}

	if tokenInfo.Iss != "accounts.google.com" && tokenInfo.Iss != "https://accounts.google.com" {
		return nil, errors.New("invalid token issuer")
	}

	webClientID := os.Getenv("GOOGLE_CLIENT_ID")
	if tokenInfo.Aud != webClientID && tokenInfo.Aud != googleIOSClientID {
		return nil, errors.New("invalid token audience")
	}

	return &tokenInfo, nil
}

func googleTokenLoginHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req GoogleTokenLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{Success: false, Error: "Invalid request body"})
		return
	}

	if req.IDToken == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{Success: false, Error: "ID token is required"})
		return
	}

	tokenInfo, err := verifyGoogleIDToken(req.IDToken)
	if err != nil {
		LogWarnWithRequest(r, LogCategoryAuth, "Google token verification failed", map[string]interface{}{
			"error": err.Error(),
		})
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{Success: false, Error: "Invalid Google token"})
		return
	}

	var userId int
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		userId = GetUserId(tx, tokenInfo.Email)
	})

	var user User
	if userId > 0 {
		vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
			if tokenInfo.EmailVerified == "true" {
				markEmailVerifiedTx(tx, userId)
			}
			joinFamilyByInviteTx(tx, GetUser(tx, userId), req.FamilyCode)
			vbolt.TxCommit(tx)
		})
		vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
			user = GetUser(tx, userId)
		})
	} else {
		createAccountRequest := CreateAccountRequest{
			Name:            tokenInfo.Name,
			Email:           tokenInfo.Email,
			Password:        "",
			ConfirmPassword: "",
			FamilyCode:      req.FamilyCode,
		}

		vbolt.WithWriteTx(appDb, func(tx *vbolt.Tx) {
			user = AddUserTx(tx, createAccountRequest, []byte{})
			if tokenInfo.EmailVerified == "true" {
				user = markEmailVerifiedTx(tx, user.Id)
			} else {
				sendVerificationEmailTx(tx, user, time.Now())
			}
			vbolt.TxCommit(tx)
		})

		if user.Id == 0 {
			LogErrorWithRequest(r, LogCategoryAuth, "Failed to create user from Google sign-in", map[string]interface{}{
				"email": redactEmail(tokenInfo.Email),
			})
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(LoginResponse{Success: false, Error: "Failed to create account"})
			return
		}

		LogInfoWithRequest(r, LogCategoryAuth, "New user created via Google sign-in", map[string]interface{}{
			"userId": user.Id,
			"email":  redactEmail(user.Email),
		})
	}

	token, err := generateAuthJwt(user, w)
	if err != nil {
		LogErrorWithRequest(r, LogCategoryAuth, "Failed to generate JWT for Google sign-in", map[string]interface{}{
			"userId": user.Id,
			"error":  err.Error(),
		})
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(LoginResponse{Success: false, Error: "Failed to generate token"})
		return
	}

	LogInfoWithRequest(r, LogCategoryAuth, "Google sign-in successful", map[string]interface{}{
		"userId": user.Id,
		"email":  redactEmail(user.Email),
	})

	resp := GetAuthResponseForUser(user)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(LoginResponse{Success: true, Token: token, Auth: resp})
}
