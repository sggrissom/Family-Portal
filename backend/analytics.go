package backend

import (
	"sort"
	"time"

	"go.hasen.dev/vbeam"
	"go.hasen.dev/vbolt"
)

func RegisterAnalyticsMethods(app *vbeam.Application) {
	vbeam.RegisterProc(app, GetAnalyticsOverview)
	vbeam.RegisterProc(app, GetUserAnalytics)
	vbeam.RegisterProc(app, GetContentAnalytics)
	vbeam.RegisterProc(app, GetSystemAnalytics)
}

type AnalyticsOverviewResponse struct {
	TotalUsers      int                 `json:"totalUsers"`
	TotalFamilies   int                 `json:"totalFamilies"`
	TotalPhotos     int                 `json:"totalPhotos"`
	TotalMilestones int                 `json:"totalMilestones"`
	ActiveUsers7d   int                 `json:"activeUsers7d"`
	ActiveUsers30d  int                 `json:"activeUsers30d"`
	NewUsers7d      int                 `json:"newUsers7d"`
	NewUsers30d     int                 `json:"newUsers30d"`
	RecentActivity  []ActivitySummary   `json:"recentActivity"`
	SystemHealth    SystemHealthSummary `json:"systemHealth"`
}

type ActivitySummary struct {
	Date       string `json:"date"`
	Photos     int    `json:"photos"`
	Milestones int    `json:"milestones"`
	Logins     int    `json:"logins"`
}

type SystemHealthSummary struct {
	PhotosProcessing int `json:"photosProcessing"`
	PhotosFailed     int `json:"photosFailed"`
}

type UserAnalyticsResponse struct {
	RegistrationTrends     []DataPoint         `json:"registrationTrends"`
	LoginActivityTrends    []DataPoint         `json:"loginActivityTrends"`
	FamilySizeDistribution []DistributionPoint `json:"familySizeDistribution"`
	UserEngagement         EngagementMetrics   `json:"userEngagement"`
	TopActiveFamilies      []FamilyActivity    `json:"topActiveFamilies"`
}

type DataPoint struct {
	Date  string `json:"date"`
	Value int    `json:"value"`
}

type DistributionPoint struct {
	Label string `json:"label"`
	Value int    `json:"value"`
}

type EngagementMetrics struct {
	Total         int `json:"total"`
	NeverLoggedIn int `json:"neverLoggedIn"`
	Active7d      int `json:"active7d"`
	Active30d     int `json:"active30d"`
	Dormant90d    int `json:"dormant90d"`
}

type FamilyActivity struct {
	FamilyName      string `json:"familyName"`
	TotalPhotos     int    `json:"totalPhotos"`
	TotalMilestones int    `json:"totalMilestones"`
	LastActive      string `json:"lastActive"`
	Score           int    `json:"score"`
}

type ContentAnalyticsResponse struct {
	PhotoUploadTrends          []DataPoint          `json:"photoUploadTrends"`
	MilestonesByCategory       []DistributionPoint  `json:"milestonesByCategory"`
	ContentPerFamily           []FamilyContentStats `json:"contentPerFamily"`
	PhotoFormats               []DistributionPoint  `json:"photoFormats"`
	AveragePhotosPerPerson     float64              `json:"averagePhotosPerPerson"`
	AverageMilestonesPerPerson float64              `json:"averageMilestonesPerPerson"`
}

type FamilyContentStats struct {
	FamilyName          string  `json:"familyName"`
	Photos              int     `json:"photos"`
	Milestones          int     `json:"milestones"`
	People              int     `json:"people"`
	PhotosPerPerson     float64 `json:"photosPerPerson"`
	MilestonesPerPerson float64 `json:"milestonesPerPerson"`
}

type SystemAnalyticsResponse struct {
	StorageUsage      StorageMetrics     `json:"storageUsage"`
	ProcessingMetrics ProcessingMetrics  `json:"processingMetrics"`
	PhotoFailures     PhotoFailureReport `json:"photoFailures"`
}

type StorageMetrics struct {
	TotalSize       int64 `json:"totalSize"`
	AverageFileSize int64 `json:"averageFileSize"`
}

type ProcessingMetrics struct {
	SuccessRate float64 `json:"successRate"`
	QueueLength int     `json:"queueLength"`
}

type PhotoFailureReport struct {
	Failed         int           `json:"failed"`
	Stuck          int           `json:"stuck"`
	RecentFailures []FailedPhoto `json:"recentFailures"`
}

type FailedPhoto struct {
	Id        int    `json:"id"`
	FilePath  string `json:"filePath"`
	CreatedAt string `json:"createdAt"`
}

func GetAnalyticsOverview(ctx *vbeam.Context, req Empty) (resp AnalyticsOverviewResponse, err error) {
	if err = requireAdminAccess(ctx); err != nil {
		return
	}

	now := time.Now()
	weekAgo := now.AddDate(0, 0, -7)
	monthAgo := now.AddDate(0, 0, -30)

	activityMap := make(map[string]*ActivitySummary)
	for i := 0; i < 7; i++ {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		activityMap[date] = &ActivitySummary{Date: date}
	}

	vbolt.IterateAll(ctx.Tx, UsersBkt, func(key int, user User) bool {
		resp.TotalUsers++
		if user.LastLogin.After(weekAgo) {
			resp.ActiveUsers7d++
		}
		if user.LastLogin.After(monthAgo) {
			resp.ActiveUsers30d++
		}
		if user.Creation.After(weekAgo) {
			resp.NewUsers7d++
		}
		if user.Creation.After(monthAgo) {
			resp.NewUsers30d++
		}
		if activity, exists := activityMap[user.LastLogin.Format("2006-01-02")]; exists {
			activity.Logins++
		}
		return true
	})

	vbolt.IterateAll(ctx.Tx, FamiliesBkt, func(key int, family Family) bool {
		resp.TotalFamilies++
		return true
	})

	vbolt.IterateAll(ctx.Tx, ImagesBkt, func(key int, photo Image) bool {
		resp.TotalPhotos++
		if activity, exists := activityMap[photo.CreatedAt.Format("2006-01-02")]; exists {
			activity.Photos++
		}
		switch photo.Status {
		case PhotoProcessing:
			resp.SystemHealth.PhotosProcessing++
		case PhotoFailed:
			resp.SystemHealth.PhotosFailed++
		}
		return true
	})

	vbolt.IterateAll(ctx.Tx, MilestoneBkt, func(key int, milestone Milestone) bool {
		resp.TotalMilestones++
		if activity, exists := activityMap[milestone.CreatedAt.Format("2006-01-02")]; exists {
			activity.Milestones++
		}
		return true
	})

	for i := 6; i >= 0; i-- {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		if activity := activityMap[date]; activity != nil {
			resp.RecentActivity = append(resp.RecentActivity, *activity)
		}
	}

	LogInfo(LogCategoryAdmin, "Analytics overview accessed", nil)
	return
}

func GetUserAnalytics(ctx *vbeam.Context, req Empty) (resp UserAnalyticsResponse, err error) {
	if err = requireAdminAccess(ctx); err != nil {
		return
	}

	now := time.Now()
	registrationMap := make(map[string]int)
	loginMap := make(map[string]int)
	for i := 0; i < 30; i++ {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		registrationMap[date] = 0
		loginMap[date] = 0
	}

	familyMembers := make(map[int]map[int]bool)
	countMember := func(familyId int, userId int) {
		if familyId == 0 || userId == 0 {
			return
		}
		if familyMembers[familyId] == nil {
			familyMembers[familyId] = make(map[int]bool)
		}
		familyMembers[familyId][userId] = true
	}

	vbolt.IterateAll(ctx.Tx, UsersBkt, func(key int, user User) bool {
		if _, exists := registrationMap[user.Creation.Format("2006-01-02")]; exists {
			registrationMap[user.Creation.Format("2006-01-02")]++
		}
		if _, exists := loginMap[user.LastLogin.Format("2006-01-02")]; exists {
			loginMap[user.LastLogin.Format("2006-01-02")]++
		}
		countMember(user.FamilyId, user.Id)

		resp.UserEngagement.Total++
		switch {
		case !user.LastLogin.After(user.Creation.Add(time.Minute)):
			resp.UserEngagement.NeverLoggedIn++
		case user.LastLogin.After(now.AddDate(0, 0, -7)):
			resp.UserEngagement.Active7d++
			resp.UserEngagement.Active30d++
		case user.LastLogin.After(now.AddDate(0, 0, -30)):
			resp.UserEngagement.Active30d++
		case user.LastLogin.Before(now.AddDate(0, 0, -90)):
			resp.UserEngagement.Dormant90d++
		}
		return true
	})

	for i := 29; i >= 0; i-- {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		resp.RegistrationTrends = append(resp.RegistrationTrends, DataPoint{
			Date:  date,
			Value: registrationMap[date],
		})
		resp.LoginActivityTrends = append(resp.LoginActivityTrends, DataPoint{
			Date:  date,
			Value: loginMap[date],
		})
	}

	vbolt.IterateAll(ctx.Tx, FamilyMembershipBkt, func(key int, membership FamilyMembership) bool {
		countMember(membership.FamilyId, membership.UserId)
		return true
	})

	familySizes := make(map[int]int)
	familyActivityMap := make(map[int]*FamilyActivity)
	vbolt.IterateAll(ctx.Tx, FamiliesBkt, func(key int, family Family) bool {
		familySizes[len(familyMembers[family.Id])]++
		familyActivityMap[family.Id] = &FamilyActivity{FamilyName: family.Name}
		return true
	})

	for size, count := range familySizes {
		if size > 0 {
			resp.FamilySizeDistribution = append(resp.FamilySizeDistribution, DistributionPoint{
				Label: formatFamilySize(size),
				Value: count,
			})
		}
	}

	active := func(activity *FamilyActivity, at time.Time) {
		if day := at.Format("2006-01-02"); at.After(time.Time{}) && day > activity.LastActive {
			activity.LastActive = day
		}
	}
	vbolt.IterateAll(ctx.Tx, ImagesBkt, func(key int, image Image) bool {
		if activity, exists := familyActivityMap[image.FamilyId]; exists {
			activity.TotalPhotos++
			active(activity, image.CreatedAt)
		}
		return true
	})
	vbolt.IterateAll(ctx.Tx, MilestoneBkt, func(key int, milestone Milestone) bool {
		if activity, exists := familyActivityMap[milestone.FamilyId]; exists {
			activity.TotalMilestones++
			active(activity, milestone.CreatedAt)
		}
		return true
	})

	for _, activity := range familyActivityMap {
		if activity.TotalPhotos > 0 || activity.TotalMilestones > 0 {
			activity.Score = activity.TotalPhotos + activity.TotalMilestones*2
			resp.TopActiveFamilies = append(resp.TopActiveFamilies, *activity)
		}
	}

	LogInfo(LogCategoryAdmin, "User analytics accessed", nil)
	return
}

func GetContentAnalytics(ctx *vbeam.Context, req Empty) (resp ContentAnalyticsResponse, err error) {
	if err = requireAdminAccess(ctx); err != nil {
		return
	}

	now := time.Now()
	photoMap := make(map[string]int)
	for i := 0; i < 30; i++ {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		photoMap[date] = 0
	}

	totalPhotos, totalMilestones := 0, 0
	familyPhotos := make(map[int]int)
	familyMilestones := make(map[int]int)
	formatMap := make(map[string]int)
	vbolt.IterateAll(ctx.Tx, ImagesBkt, func(key int, photo Image) bool {
		totalPhotos++
		familyPhotos[photo.FamilyId]++
		formatMap[photo.MimeType]++
		if _, exists := photoMap[photo.CreatedAt.Format("2006-01-02")]; exists {
			photoMap[photo.CreatedAt.Format("2006-01-02")]++
		}
		return true
	})

	categoryMap := make(map[string]int)
	vbolt.IterateAll(ctx.Tx, MilestoneBkt, func(key int, milestone Milestone) bool {
		totalMilestones++
		familyMilestones[milestone.FamilyId]++
		categoryMap[milestone.Category]++
		return true
	})

	for i := 29; i >= 0; i-- {
		date := now.AddDate(0, 0, -i).Format("2006-01-02")
		resp.PhotoUploadTrends = append(resp.PhotoUploadTrends, DataPoint{
			Date:  date,
			Value: photoMap[date],
		})
	}

	for category, count := range categoryMap {
		resp.MilestonesByCategory = append(resp.MilestonesByCategory, DistributionPoint{
			Label: category,
			Value: count,
		})
	}

	for format, count := range formatMap {
		resp.PhotoFormats = append(resp.PhotoFormats, DistributionPoint{
			Label: format,
			Value: count,
		})
	}

	homePeople := make(map[int]int)
	totalPeople := 0
	vbolt.IterateAll(ctx.Tx, PeopleBkt, func(key int, person Person) bool {
		if person.FamilyId != 0 {
			homePeople[person.FamilyId]++
			totalPeople++
		}
		return true
	})

	vbolt.IterateAll(ctx.Tx, FamiliesBkt, func(key int, family Family) bool {
		stats := FamilyContentStats{
			FamilyName: family.Name,
			People:     homePeople[family.Id],
			Photos:     familyPhotos[family.Id],
			Milestones: familyMilestones[family.Id],
		}
		if stats.People > 0 {
			stats.PhotosPerPerson = float64(stats.Photos) / float64(stats.People)
			stats.MilestonesPerPerson = float64(stats.Milestones) / float64(stats.People)
		}
		if stats.Photos > 0 || stats.Milestones > 0 {
			resp.ContentPerFamily = append(resp.ContentPerFamily, stats)
		}
		return true
	})

	if totalPeople > 0 {
		resp.AveragePhotosPerPerson = float64(totalPhotos) / float64(totalPeople)
		resp.AverageMilestonesPerPerson = float64(totalMilestones) / float64(totalPeople)
	}

	LogInfo(LogCategoryAdmin, "Content analytics accessed", nil)
	return
}

func GetSystemAnalytics(ctx *vbeam.Context, req Empty) (resp SystemAnalyticsResponse, err error) {
	if err = requireAdminAccess(ctx); err != nil {
		return
	}

	stuck := stuckMediaCheck(ctx.Tx)
	var total, processing, failed int
	var totalSize int64
	var failures []FailedPhoto
	vbolt.IterateAll(ctx.Tx, ImagesBkt, func(key int, photo Image) bool {
		total++
		totalSize += int64(photo.FileSize)
		switch {
		case photo.Status == PhotoFailed:
			failed++
			failures = append(failures, FailedPhoto{
				Id:        photo.Id,
				FilePath:  photo.FilePath,
				CreatedAt: photo.CreatedAt.Format("2006-01-02 15:04"),
			})
		case stuck(photo):
			resp.PhotoFailures.Stuck++
		}
		if photo.Status == PhotoProcessing {
			processing++
		}
		return true
	})

	resp.StorageUsage.TotalSize = totalSize
	if total > 0 {
		resp.StorageUsage.AverageFileSize = totalSize / int64(total)
	}

	resp.ProcessingMetrics = ProcessingMetrics{SuccessRate: 100, QueueLength: processing}
	if total > 0 {
		resp.ProcessingMetrics.SuccessRate = float64(total-failed) / float64(total) * 100
	}

	sort.Slice(failures, func(i, j int) bool {
		return failures[i].CreatedAt > failures[j].CreatedAt
	})
	if len(failures) > 20 {
		failures = failures[:20]
	}
	resp.PhotoFailures.Failed = failed
	resp.PhotoFailures.RecentFailures = failures

	LogInfo(LogCategoryAdmin, "System analytics accessed", nil)
	return
}

func formatFamilySize(size int) string {
	switch size {
	case 0:
		return "0 members"
	case 1:
		return "1 member"
	case 2:
		return "2 members"
	case 3:
		return "3 members"
	case 4:
		return "4 members"
	case 5:
		return "5 members"
	default:
		return "6+ members"
	}
}
