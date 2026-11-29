package backend

import (
	"bytes"
	"embed"
	"fmt"
	"image"
	_ "image/jpeg"
	"time"

	"go.hasen.dev/vbolt"
)

// Stock photos from Pexels, downscaled to 1600px on the long edge. Pexels
// licensing allows use without attribution.
//
//go:embed seedphotos/*.jpg
var seedPhotoFiles embed.FS

// photo writes an Image row in the processing state and tags the people in it.
// The bytes ride along in a SeedPhoto, because the original cannot be written
// until the caller has committed; see ProcessSeedPhotos.
func (s *seeder) photo(familyId int, owner User, file, title, description string, on time.Time, people []Person, tags ...Tag) Image {
	data, err := seedPhotoFiles.ReadFile("seedphotos/" + file)
	if err != nil {
		s.fail(fmt.Errorf("seed photo %q: %w", file, err))
		return Image{}
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		s.fail(fmt.Errorf("seed photo %q: %w", file, err))
		return Image{}
	}
	filename, err := generateUniqueFilename(file)
	if err != nil {
		s.fail(err)
		return Image{}
	}

	photo := Image{
		FamilyId:         familyId,
		OwnerUserId:      owner.Id,
		OriginalFilename: file,
		MimeType:         "image/jpeg",
		FileSize:         len(data),
		Width:            config.Width,
		Height:           config.Height,
		FilePath:         "photos/" + filename,
		Title:            title,
		Description:      description,
		PhotoDate:        on,
		CreatedAt:        s.now,
	}
	admitMedia(&photo)
	createImage(s.tx, &photo)

	for _, person := range people {
		AddPersonToPhoto(s.tx, photo.Id, person.Id, familyId)
	}
	for _, tag := range tags {
		addTagToPhoto(s.tx, photo.Id, tag.Id, familyId)
	}

	s.sum.Photos++
	s.sum.PhotoJobs = append(s.sum.PhotoJobs, SeedPhoto{ImageId: photo.Id, FilePath: photo.FilePath, Data: data})
	return photo
}

// profile makes a photo the person's avatar. The crop is the transform origin
// in percent of the square-cropped photo, and the zoom about it.
func (s *seeder) profile(person Person, photo Image, cropX, cropY, scale float64) {
	if person.Id == 0 || photo.Id == 0 {
		return
	}
	person = GetPersonById(s.tx, person.Id)
	person.ProfilePhotoId = photo.Id
	person.ProfileCropX = cropX
	person.ProfileCropY = cropY
	person.ProfileCropScale = scale
	vbolt.Write(s.tx, PeopleBkt, person.Id, &person)
}

func (s *seeder) appearancePhotos(appearance Appearance, photos ...Image) {
	ids := make([]int, 0, len(photos))
	for _, photo := range photos {
		ids = append(ids, photo.Id)
	}
	if err := replaceAppearancePhotoRowsTx(s.tx, appearance, ids); err != nil {
		s.fail(fmt.Errorf("appearance photos: %w", err))
	}
}

type SeedPhoto struct {
	ImageId  int
	FilePath string
	Data     []byte
}

// ProcessSeedPhotos renders the variants for a committed seed run. A running
// server hands them to its photo worker; the CLI has none, so it does the work
// inline against its own database handle.
var processSeedPhotos = ProcessSeedPhotos

func ProcessSeedPhotos(db *vbolt.DB, jobs []SeedPhoto) {
	if len(jobs) == 0 {
		return
	}
	var ids, unwritten []int
	for _, job := range jobs {
		if err := writePhotoOriginal(job.FilePath, job.Data); err != nil {
			LogErrorSimple(LogCategoryWorker, "Failed to write a seeded photo's original", map[string]interface{}{
				"photoId": job.ImageId,
				"error":   err.Error(),
			})
			unwritten = append(unwritten, job.ImageId)
			continue
		}
		ids = append(ids, job.ImageId)
	}
	if len(unwritten) > 0 {
		vbolt.WithWriteTx(db, func(tx *vbolt.Tx) {
			for _, id := range unwritten {
				if image := GetImageById(tx, id); image.Id != 0 {
					mediaFailed(&image, "The original could not be saved.")
					saveImage(tx, &image)
				}
			}
			vbolt.TxCommit(tx)
		})
	}
	if activePhotoWorker() != nil {
		queuePhotoProcessing(ids...)
		return
	}
	pw := newPhotoWorker(db)
	for _, id := range ids {
		pw.processPhoto(id)
	}
}
