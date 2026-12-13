package backend

import (
	"math"

	"go.hasen.dev/vpack"
)

// A Focus is the point of an image to keep in view when it is cropped, as
// fractions of its width and height from the top left.
type Focus struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

func (f *Focus) clamped() *Focus {
	if f == nil || math.IsNaN(f.X) || math.IsNaN(f.Y) {
		return nil
	}
	return &Focus{X: math.Min(math.Max(f.X, 0), 1), Y: math.Min(math.Max(f.Y, 0), 1)}
}

func packOptionalFocus(f **Focus, buf *vpack.Buffer) {
	present := *f != nil
	vpack.Bool(&present, buf)
	if !present {
		*f = nil
		return
	}
	if *f == nil {
		*f = &Focus{}
	}
	vpack.Float64(&(*f).X, buf)
	vpack.Float64(&(*f).Y, buf)
}
