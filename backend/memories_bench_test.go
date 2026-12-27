package backend

import (
	"fmt"
	"testing"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

// BenchmarkMemoriesQuotes is Explore's four-quote request; its cost should
// not grow with the number of photos.
func BenchmarkMemoriesQuotes(b *testing.B) {
	for _, photos := range []int{10, 1000, 10000} {
		b.Run(fmt.Sprintf("photos=%d", photos), func(b *testing.B) {
			fx := setupMemoryFixture(b)
			fx.addUnrelatedPhotos(b, photos)
			token, _ := generateJwtTokenString(fx.userA)
			req := GetMemoriesRequest{Today: "2026-11-08", Seed: 1, Kinds: []string{MemoryQuote}, Limit: 4}
			b.ReportAllocs()
			vbolt.WithReadTx(fx.db, func(tx *vbolt.Tx) {
				ctx := &vbeam.Context{Tx: tx, Token: token}
				for b.Loop() {
					if _, err := GetMemories(ctx, req); err != nil {
						b.Fatal(err)
					}
				}
			})
		})
	}
}
