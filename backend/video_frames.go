package backend

import (
	"bytes"
	"errors"
	"family/cfg"
	"family/vision"
	"fmt"
	"image/jpeg"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/disintegration/imaging"
	"go.hasen.dev/vbolt"
	"go.hasen.dev/vpack"
)

const (
	videoFramesVersion = 1
	videoFacesVersion  = 1
	frameThumbWidth    = 320
	framesTimeout      = 30 * time.Minute
)

type VideoFrame struct {
	OffsetMs int
	Vector   []float32
}

type VideoFrames struct {
	ImageId      int
	FamilyId     int
	Model        string
	Version      int
	Frames       []VideoFrame
	ThumbBytes   int
	FacesVersion int
}

func PackVideoFrame(self *VideoFrame, buf *vpack.Buffer) {
	vpack.Int(&self.OffsetMs, buf)
	packFloat32Slice(&self.Vector, buf)
}

func PackVideoFrames(self *VideoFrames, buf *vpack.Buffer) {
	version := vpack.Version(2, buf)
	vpack.Int(&self.ImageId, buf)
	vpack.Int(&self.FamilyId, buf)
	vpack.String(&self.Model, buf)
	vpack.Int(&self.Version, buf)
	vpack.Slice(&self.Frames, PackVideoFrame, buf)
	vpack.Int(&self.ThumbBytes, buf)
	if version >= 2 {
		vpack.Int(&self.FacesVersion, buf)
	}
}

var VideoFramesBkt = vbolt.Bucket(&cfg.Info, "video_frames", vpack.FInt, PackVideoFrames)
var VideoFramesByFamilyIndex = vbolt.Index(&cfg.Info, "video_frames_by_family", vpack.FInt, vpack.FInt)

func GetVideoFrames(tx *vbolt.Tx, imageId int) (f VideoFrames, ok bool) {
	ok = vbolt.Read(tx, VideoFramesBkt, imageId, &f)
	return
}

func videoFramesOutdated(f VideoFrames, found bool) bool {
	return !found || f.Model != clipModelId || f.Version < videoFramesVersion
}

func videoNeedsFrames(tx *vbolt.Tx, image Image) bool {
	if !image.IsVideo() || image.Status != PhotoReady || image.PlaybackKey == "" {
		return false
	}
	f, found := GetVideoFrames(tx, image.Id)
	return videoFramesOutdated(f, found)
}

// videoNeedsFaces is a video whose current frames haven't been through face
// detection. Faces come from the stored frames, so they wait for them.
func videoNeedsFaces(tx *vbolt.Tx, image Image) bool {
	if !image.IsVideo() || image.Status != PhotoReady || image.PlaybackKey == "" {
		return false
	}
	f, found := GetVideoFrames(tx, image.Id)
	return !videoFramesOutdated(f, found) && f.FacesVersion < videoFacesVersion
}

func writeVideoFramesTx(tx *vbolt.Tx, f *VideoFrames) {
	vbolt.Write(tx, VideoFramesBkt, f.ImageId, f)
	vbolt.SetTargetSingleTerm(tx, VideoFramesByFamilyIndex, f.ImageId, f.FamilyId)
	invalidateFamilyFrames(f.FamilyId)
}

func deleteVideoFramesTx(tx *vbolt.Tx, imageId int) {
	if f, ok := GetVideoFrames(tx, imageId); ok {
		invalidateFamilyFrames(f.FamilyId)
	}
	vbolt.Delete(tx, VideoFramesBkt, imageId)
	vbolt.DeleteTargetTerms(tx, VideoFramesByFamilyIndex, imageId)
}

// videoFramesDir holds a video's frame thumbnails, named by offset. It sits
// in a dot directory so media migration leaves it alone, like .scratch.
func videoFramesDir(image Image) string {
	id := strings.TrimSuffix(filepath.Base(image.FilePath), filepath.Ext(image.FilePath))
	if id == "" || id == "." {
		return ""
	}
	return filepath.Join(cfg.MediaDir, ".frames", id)
}

func frameThumbPath(image Image, offsetMs int) string {
	dir := videoFramesDir(image)
	if dir == "" {
		return ""
	}
	return filepath.Join(dir, strconv.Itoa(offsetMs)+".jpg")
}

func deleteVideoFrameFiles(image Image) {
	if dir := videoFramesDir(image); dir != "" && image.IsVideo() {
		os.RemoveAll(dir)
	}
}

// familyFrames caches each family's frame vectors by video, like
// familyVectors does for photo embeddings.
var familyFrames = struct {
	sync.Mutex
	byFamily map[int]map[int][]VideoFrame
}{byFamily: map[int]map[int][]VideoFrame{}}

func invalidateFamilyFrames(familyId int) {
	familyFrames.Lock()
	delete(familyFrames.byFamily, familyId)
	familyFrames.Unlock()
}

func framesForFamily(tx *vbolt.Tx, familyId int) map[int][]VideoFrame {
	familyFrames.Lock()
	cached, ok := familyFrames.byFamily[familyId]
	familyFrames.Unlock()
	if ok {
		return cached
	}
	var ids []int
	vbolt.ReadTermTargets(tx, VideoFramesByFamilyIndex, familyId, &ids, vbolt.Window{})
	var records []VideoFrames
	vbolt.ReadSlice(tx, VideoFramesBkt, ids, &records)
	loaded := map[int][]VideoFrame{}
	for _, f := range records {
		if f.Model == clipModelId && len(f.Frames) > 0 {
			loaded[f.ImageId] = f.Frames
		}
	}
	familyFrames.Lock()
	familyFrames.byFamily[familyId] = loaded
	familyFrames.Unlock()
	return loaded
}

// mediaSimilarity scores a photo by its embedding and a video by the better
// of its poster and its best frame.
func mediaSimilarity(tx *vbolt.Tx, familyId, id int, query []float32) (score float64, frameAt int, fromFrame, known bool) {
	if v, ok := vectorsForFamily(tx, familyId)[id]; ok {
		score, known = float64(vision.Dot(query, v)), true
	}
	if frames, ok := framesForFamily(tx, familyId)[id]; ok {
		if s, at, ok := bestFrame(frames, query); ok && (!known || s > score) {
			score, frameAt, fromFrame, known = s, at, true, true
		}
	}
	return
}

// bestFrame is the frame closest to query, or ok false without frames.
func bestFrame(frames []VideoFrame, query []float32) (score float64, offsetMs int, ok bool) {
	for _, f := range frames {
		if s := float64(vision.Dot(query, f.Vector)); !ok || s > score {
			score, offsetMs, ok = s, f.OffsetMs, true
		}
	}
	return
}

type sampledFrames struct {
	offsets []int
	files   []string
}

func (s sampledFrames) fileAt(offsetMs int) (string, bool) {
	for i, at := range s.offsets {
		if at == offsetMs {
			return s.files[i], true
		}
	}
	return "", false
}

// extractFrames writes the video's sampled frames into workDir. A video
// ffmpeg can't sample gives no frames rather than an error.
func (w *videoAnalysisWorker) extractFrames(image Image, source, workDir string) sampledFrames {
	var s sampledFrames
	probe, err := w.tools.probe(w.ctx, source)
	if err != nil {
		LogWarn(LogCategoryWorker, "Video analysis could not probe the video", map[string]interface{}{"videoId": image.Id, "error": err.Error()})
		return s
	}
	convert := ""
	if probe.HDR {
		convert = hdrTonemap
	}
	_, stderr, err := w.tools.runLogged(w.ctx, framesTimeout, w.tools.ffmpeg,
		"-nostdin", "-hide_banner", "-v", "info", "-i", source, "-an",
		"-vf", vision.FrameSelectFilter(probe.Duration, convert),
		"-fps_mode", "vfr", "-q:v", "4", filepath.Join(workDir, "frame-%03d.jpg"))
	if err != nil {
		LogWarn(LogCategoryWorker, "Video analysis could not sample frames", map[string]interface{}{"videoId": image.Id, "error": err.Error()})
		return s
	}
	times := vision.ParseFrameTimes(stderr)
	for _, i := range vision.ThinFrames(len(times), vision.MaxFrames) {
		s.offsets = append(s.offsets, int(times[i]/time.Millisecond))
		s.files = append(s.files, filepath.Join(workDir, fmt.Sprintf("frame-%03d.jpg", i+1)))
	}
	return s
}

// embedFrames embeds the sampled frames and leaves a thumbnail of each
// distinct one in the video's frames directory.
func (w *videoAnalysisWorker) embedFrames(image Image, sampled sampledFrames) ([]VideoFrame, int, error) {
	var offsets []int
	var vectors [][]float32
	var files []string
	for i, file := range sampled.files {
		data, err := os.ReadFile(file)
		if err != nil {
			continue
		}
		vector, model, err := w.client.embedImage(data)
		if errors.Is(err, errVisionUnavailable) {
			noteVisionReachable(false)
			return nil, 0, retryBecause("frame embedding", err)
		}
		if errors.Is(err, errRetryLater) {
			return nil, 0, err
		}
		if err != nil || model != clipModelId {
			LogWarn(LogCategoryWorker, "Video frame not embedded", map[string]interface{}{"videoId": image.Id, "frame": i, "model": model, "error": fmt.Sprint(err)})
			continue
		}
		noteVisionReachable(true)
		offsets = append(offsets, sampled.offsets[i])
		vectors = append(vectors, vector)
		files = append(files, file)
	}

	dir := videoFramesDir(image)
	os.RemoveAll(dir)
	if err := os.MkdirAll(dir, 0750); err != nil {
		return nil, 0, retryBecause("frames directory", err)
	}
	var frames []VideoFrame
	thumbs := 0
	for _, k := range vision.DistinctFrames(vectors) {
		n, err := writeFrameThumb(files[k], frameThumbPath(image, offsets[k]))
		if err != nil {
			return nil, 0, retryBecause("frame thumbnail", err)
		}
		thumbs += n
		frames = append(frames, VideoFrame{OffsetMs: offsets[k], Vector: vectors[k]})
	}
	return frames, thumbs, nil
}

func writeFrameThumb(src, dst string) (int, error) {
	img, err := imaging.Open(src)
	if err != nil {
		return 0, err
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, imaging.Resize(img, frameThumbWidth, 0, imaging.Lanczos), &jpeg.Options{Quality: 80}); err != nil {
		return 0, err
	}
	return buf.Len(), os.WriteFile(dst, buf.Bytes(), 0640)
}

func serveVideoFrame(w http.ResponseWriter, r *http.Request, image Image, offset string) {
	offsetMs, err := strconv.Atoi(offset)
	if err != nil || !image.IsVideo() || offsetMs < 0 {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	path := frameThumbPath(image, offsetMs)
	if path == "" {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeFile(w, r, path)
}
