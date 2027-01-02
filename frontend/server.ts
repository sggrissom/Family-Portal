import * as rpc from "vlens/rpc"

export type StatedRelation = number;
export const StatedNone: StatedRelation = 0;
export const StatedChild: StatedRelation = 1;
export const StatedParent: StatedRelation = 2;
export const StatedSibling: StatedRelation = 3;
export const StatedPartner: StatedRelation = 4;
export const StatedFormerPartner: StatedRelation = 5;

export type TranscriptStatus = number;
export const TranscriptDone: TranscriptStatus = 0;
export const TranscriptNoSpeech: TranscriptStatus = 1;
export const TranscriptFailed: TranscriptStatus = 2;
export const TranscriptRemoved: TranscriptStatus = 3;

export type AccessLevel = number;
export const AccessNone: AccessLevel = 0;
export const AccessView: AccessLevel = 1;
export const AccessContribute: AccessLevel = 2;
export const AccessAdmin: AccessLevel = 3;

export type LinkStatus = number;
export const LinkPending: LinkStatus = 0;
export const LinkAccepted: LinkStatus = 1;
export const LinkRevoked: LinkStatus = 2;

export type GenderType = number;
export const Male: GenderType = 0;
export const Female: GenderType = 1;
export const Unknown: GenderType = 2;

export type MeasurementType = number;
export const Height: MeasurementType = 0;
export const Weight: MeasurementType = 1;

export type MediaKind = number;
export const MediaPhoto: MediaKind = 0;
export const MediaVideo: MediaKind = 1;

export type RelationKind = number;
export const RelationParent: RelationKind = 0;
export const RelationSibling: RelationKind = 1;
export const RelationPartner: RelationKind = 2;
export const RelationFormerPartner: RelationKind = 3;

export type BookItemKind = number;
export const BookItemMilestone: BookItemKind = 0;
export const BookItemPhoto: BookItemKind = 1;
export const BookItemInterview: BookItemKind = 2;

// Errors
export const ErrLoginFailure = "LoginFailure";
export const ErrAuthFailure = "AuthFailure";
export const ErrFaceAnalysisUnavailable = "Face analysis is not available on this server";
export const ErrPhotoWorkerUnavailable = "Photo processing is not running on this server";
export const ErrAdminRequired = "Unauthorized: Admin access required";
export const ErrUserNotFound = "No such user";
export const ErrSeedPasswordRequired = "A password for the seeded accounts is required";
export const ErrSeedDomainInvalid = "Email domain must look like example.test";
export const ErrSeedEmailsExist = "Accounts already exist at that email domain";
export const ErrSeedRunNotFound = "No such seed run";
export const ErrSeedConfirmationMismatch = "Type the email domain exactly to confirm";
export const ErrPersonNotFound = "Person not found or not in your family";
export const ErrRelationToSelf = "A person cannot be related to themselves";
export const ErrInterviewQuestionsChanged = "Someone else saved the question list after you opened it. Reload to see their changes.";
export const ErrInterviewQuestionNotFound = "Question not found or not in your family";
export const ErrFaceNotFound = "Face not found or access denied";
export const ErrHighlightsChanged = "Someone else changed these highlights after you opened them. Reload to see their changes.";
export const ErrHighlightClipNotHere = "Highlights can only hold clips from this event's performance videos";
export const ErrHighlightPersonNotInCast = "Highlights are only for people who performed at this event";
export const ErrClipNotFound = "Clip not found or access denied";
export const ErrClipChanged = "Someone else changed this clip after you opened it. Reload to see their changes.";
export const ErrClipVideoNotReady = "Clips can only be made once the video is ready to play";
export const ErrInvalidCadence = "Choose when interviews should be suggested";
export const ErrInterviewCategory = "Interview answers can only be changed from the interview";
export const ErrArchiveImportNotFound = "That import could not be found.";
export const ErrArchiveImportUnavailable = "Archive imports are not available on this server right now.";
export const ErrPhotoNotFoundOrDenied = "Photo not found or access denied";
export const ErrDateRequired = "Choose when this happened";
export const ErrBookNotFound = "Book not found or not in your family";
export const ErrBookChanged = "Someone else saved this book after you opened it. Reload to see their changes.";
export const ErrLinkNotFound = "Family link not found";
export const ErrLinkToSelf = "A family cannot be linked to itself";
export const ErrLinkExists = "These families are already linked in that direction";
export const ErrInvalidAge = "Age must be between 0 and 100 years";
export const ErrMediaNotFound = "media object not found";
export const ErrVideoNotFound = "Video not found or access denied";
export const ErrTooManyPhotos = "That is more photos than one record can hold";
export const ErrInvalidActivityDate = "Dates must be in YYYY-MM-DD format";
export const ErrMailNotConfigured = "email delivery is not configured";
export const ErrInterviewNotFound = "Interview not found or not in your family";
export const ErrInterviewInProgress = "There's already an interview in progress for this person";
export const ErrAnswerNotFound = "Answer the question before adding a note";
export const ErrInterviewChanged = "Someone else changed this interview after you opened it. Reload to see their changes.";
export const ErrVideoDisabled = "Video uploads are not turned on for this family.";
export const ErrVideoUnavailable = "Video uploads are not available on this server right now.";
export const ErrVideoUploadNotFound = "That upload could not be found.";
export const ErrVideoUploadExpired = "This upload expired before it finished. Please try again.";
export const ErrVideoUploadMissing = "The video hasn't finished uploading yet.";
export const ErrFamilyAccessDenied = "Access denied: record belongs to another family";
export const ErrNoFamily = "User is not part of a family";
export const ErrCannotRemoveHomeRoster = "Cannot remove a person from their home family";
export const ErrTranscriptNotFound = "Transcript not found or access denied";

export interface CreateAccountRequest {
    name: string
    email: string
    password: string
    confirmPassword: string
    familyCode: string
    initialPersonName: string
    initialPersonGender: number
    initialPersonBirthdate: string
    claimPersonId: number
}

export interface CreateAccountResponse {
    success: boolean
    error: string
    token: string
    auth: AuthResponse
}

export interface Empty {
}

export interface AuthResponse {
    id: number
    name: string
    email: string
    isAdmin: boolean
    emailVerified: boolean
    familyId: number
    personId: number
    families: FamilyRef[]
}

export interface FamilyInfoResponse {
    id: number
    name: string
    inviteCode: string
    families: FamilyInfo[]
}

export interface JoinFamilyRequest {
    inviteCode: string
}

export interface JoinFamilyResponse {
    success: boolean
    error: string
    auth: AuthResponse
}

export interface GetInviteClaimsRequest {
    code: string
}

export interface GetInviteClaimsResponse {
    familyName: string
    claims: InviteClaim[]
}

export interface ListFamilyMembersRequest {
    familyId: number
}

export interface ListFamilyMembersResponse {
    familyId: number
    members: FamilyMemberView[]
    callerIsOwner: boolean
}

export interface FamilyIdRequest {
    familyId: number
}

export interface LeaveFamilyResponse {
    success: boolean
    error: string
    auth: AuthResponse
}

export interface RemoveFamilyMemberRequest {
    familyId: number
    userId: number
}

export interface RemoveFamilyMemberResponse {
    success: boolean
    error: string
    members: FamilyMemberView[]
}

export interface RotateInviteCodeResponse {
    success: boolean
    error: string
    familyId: number
    inviteCode: string
}

export interface RequestPasswordResetRequest {
    email: string
}

export interface RequestPasswordResetResponse {
    success: boolean
    error: string
}

export interface ValidatePasswordResetTokenRequest {
    token: string
}

export interface ValidatePasswordResetTokenResponse {
    valid: boolean
}

export interface ResetPasswordRequest {
    token: string
    password: string
    confirmPassword: string
}

export interface ResetPasswordResponse {
    success: boolean
    error: string
}

export interface ListFamilyLinksRequest {
    familyId: number
}

export interface ListFamilyLinksResponse {
    links: FamilyLinkView[]
}

export interface CreateFamilyLinkRequest {
    familyId: number
    inviteCode: string
    kind: string
    scopes: LinkScopes
}

export interface CreateFamilyLinkResponse {
    success: boolean
    error: string
    link: FamilyLinkView
}

export interface FamilyLinkIdRequest {
    id: number
}

export interface AcceptFamilyLinkRequest {
    id: number
    showOnHome: boolean | null
}

export interface FamilyLinkActionResponse {
    success: boolean
    error: string
    link: FamilyLinkView
}

export interface UpdateFamilyLinkRequest {
    id: number
    kind: string
    scopes: LinkScopes
}

export interface GetPersonSharingRequest {
    personId: number
}

export interface GetPersonSharingResponse {
    personId: number
    homeFamilyId: number
    sharedWith: SharedRosterRef[]
    canShare: ShareTargetRef[]
    manageable: boolean
}

export interface SharePersonRequest {
    personId: number
    familyId: number
    relationship: string
}

export interface PersonSharingActionResponse {
    success: boolean
    error: string
    sharing: GetPersonSharingResponse
}

export interface UnsharePersonRequest {
    personId: number
    familyId: number
}

export interface AddPersonRequest {
    name: string
    gender: number
    birthdate: string
    statedBirth: StatedDate | null
    isPregnancy: boolean
    familyId: number
    extended: boolean
    birthTime: string | null
    birthPlace: string | null
    birthWeight: CheckupValue | null
    birthLength: CheckupValue | null
    died: boolean | null
    statedDeath: StatedDate | null
    stated: StatedRelation
    anchorId: number
    additionalAnchorIds: number[]
    childIds: number[]
}

export interface GetPersonResponse {
    person: Person
    growthData: GrowthData[]
    milestones: Milestone[]
    photos: Image[]
    interviews: Interview[]
}

export interface ListPeopleResponse {
    people: Person[]
    relations: Relation[]
    families: FamilyLabel[]
}

export interface GetPersonRequest {
    id: number
}

export interface UpdatePersonRequest {
    id: number
    name: string
    gender: number
    birthdate: string
    statedBirth: StatedDate | null
    isPregnancy: boolean
    birthTime: string | null
    birthPlace: string | null
    birthWeight: CheckupValue | null
    birthLength: CheckupValue | null
    died: boolean | null
    statedDeath: StatedDate | null
}

export interface ListHouseholdPeopleResponse {
    households: HouseholdPeople[]
}

export interface SetPeopleExtendedRequest {
    familyId: number
    personIds: number[]
    extended: boolean
}

export interface SetPeopleExtendedResponse {
    household: HouseholdPeople
}

export interface SetProfilePhotoRequest {
    personId: number
    photoId: number
    cropX: number
    cropY: number
    cropScale: number
}

export interface SetProfilePhotoResponse {
    person: Person
}

export interface MergePeopleRequest {
    sourcePersonId: number
    targetPersonId: number
}

export interface MergePeopleResponse {
    success: boolean
    targetPerson: Person
    mergedGrowthCount: number
    mergedMilestones: number
    mergedPhotos: number
    mergedEntries: number
    mergedResults: number
}

export interface PersonDeletionRequest {
    personId: number
}

export interface PersonDeletionSummary {
    personId: number
    name: string
    milestones: number
    growthRecords: number
    photoTags: number
    faces: number
    activityRoles: number
    results: number
    relations: number
    sharedFamilies: number
    books: number
    interviews: number
}

export interface DeletePersonResponse {
    success: boolean
    deleted: PersonDeletionSummary
}

export interface GetFamilyTimelineRequest {
    from: string
    to: string
    skipMilestones: boolean
    skipPhotos: boolean
    includeActivities: boolean
    includeUntaggedPhotos: boolean
}

export interface GetFamilyTimelineResponse {
    people: FamilyTimelineItem[]
    relations: Relation[]
    years: number[]
    appearances: TimelineAppearance[]
    untaggedPhotos: Image[]
}

export interface GetPersonRelationsRequest {
    personId: number
}

export interface GetPersonRelationsResponse {
    personId: number
    relations: RelationView[]
    manageable: boolean
}

export interface GetRelationLabelsRequest {
    subjectId: number
}

export interface GetRelationLabelsResponse {
    subjectId: number
    labels: RelationLabelEntry[]
}

export interface AddRelationRequest {
    personId: number
    anchorId: number
    stated: StatedRelation
    additionalAnchorIds: number[]
}

export interface RelationActionResponse {
    success: boolean
    error: string
    relations: GetPersonRelationsResponse
}

export interface RemoveRelationRequest {
    relationId: number
}

export interface AddGrowthDataRequest {
    personId: number
    measurementType: string
    value: number
    unit: string
    recordTime: RecordTime | null
}

export interface AddGrowthDataResponse {
    growthData: GrowthData
}

export interface AddCheckupRequest {
    personId: number
    recordTime: RecordTime | null
    height: CheckupValue | null
    weight: CheckupValue | null
}

export interface AddCheckupResponse {
    growthData: GrowthData[]
}

export interface GetGrowthDataRequest {
    id: number
}

export interface GetGrowthDataResponse {
    growthData: GrowthData
}

export interface UpdateGrowthDataRequest {
    id: number
    measurementType: string
    value: number
    unit: string
    recordTime: RecordTime | null
}

export interface UpdateGrowthDataResponse {
    growthData: GrowthData
}

export interface DeleteGrowthDataRequest {
    id: number
}

export interface DeleteGrowthDataResponse {
    success: boolean
}

export interface AddMilestoneRequest {
    personId: number
    description: string
    category: string
    context: string
    photoIds: number[]
    tagIds: number[]
    recordTime: RecordTime | null
}

export interface AddMilestoneResponse {
    milestone: Milestone
}

export interface GetPersonMilestonesRequest {
    personId: number
}

export interface GetPersonMilestonesResponse {
    milestones: Milestone[]
}

export interface GetMilestoneRequest {
    id: number
}

export interface GetMilestoneResponse {
    milestone: Milestone
}

export interface UpdateMilestoneRequest {
    id: number
    description: string
    category: string
    context: string
    photoIds: number[]
    tagIds: number[]
    recordTime: RecordTime | null
}

export interface UpdateMilestoneResponse {
    milestone: Milestone
}

export interface DeleteMilestoneRequest {
    id: number
}

export interface DeleteMilestoneResponse {
    success: boolean
}

export interface SearchMilestonesRequest {
    query: string
    limit: number | null
}

export interface SearchMilestonesResponse {
    milestones: Milestone[]
    interviews: Interview[]
    query: string
}

export interface UpdateMilestoneTagsRequest {
    milestoneId: number
    tagIds: number[]
}

export interface UpdateMilestoneTagsResponse {
}

export interface GetInterviewQuestionsRequest {
    familyId: number
}

export interface InterviewQuestionsResponse {
    familyId: number
    revision: number
    cadence: InterviewCadence
    questions: InterviewQuestion[]
    suggested: InterviewQuestion[]
    defaults: InterviewQuestion[]
    usage: Record<number, QuestionUsage>
}

export interface SaveInterviewQuestionsRequest {
    familyId: number
    revision: number
    questions: InterviewQuestionInput[]
    deleteIds: number[]
}

export interface MergeInterviewQuestionsRequest {
    fromId: number
    intoId: number
    revision: number
}

export interface SetInterviewCadenceRequest {
    familyId: number
    cadence: InterviewCadence
}

export interface SetInterviewCadenceResponse {
    cadence: InterviewCadence
}

export interface GetInterviewSetupRequest {
    personId: number
}

export interface GetInterviewSetupResponse {
    person: Person
    questions: InterviewQuestion[]
    retired: InterviewQuestion[]
    inProgress: Interview
    answered: number
}

export interface StartInterviewRequest {
    personId: number
    date: string
    questionIds: number[]
    defaultKeys: string[]
    oneOffQuestions: string[]
}

export interface InterviewResponse {
    interview: Interview
}

export interface GetInterviewRequest {
    id: number
}

export interface GetInterviewResponse {
    interview: Interview
    person: Person
    questions: InterviewQuestion[]
    answers: Milestone[]
    previous: Record<number, PreviousAnswer[]>
}

export interface SaveInterviewAnswerRequest {
    interviewId: number
    questionId: number
    answer: string
    skipped: boolean
}

export interface SaveInterviewAnswerResponse {
    interview: Interview
    answer: Milestone
}

export interface SetInterviewAnswerNoteRequest {
    interviewId: number
    questionId: number
    note: string
}

export interface SetInterviewAnswerNoteResponse {
    answer: Milestone
}

export interface AddInterviewQuestionRequest {
    interviewId: number
    text: string
    afterQuestionId: number
    keep: boolean
}

export interface AddInterviewQuestionResponse {
    interview: Interview
    question: InterviewQuestion
}

export interface UpdateInterviewRequest {
    id: number
    version: number
    date: string
    title: string
    notes: string
    photoId: number
    status: string
}

export interface DeleteInterviewRequest {
    id: number
}

export interface DeleteInterviewResponse {
    personId: number
}

export interface GetPersonInterviewsRequest {
    personId: number
}

export interface GetPersonInterviewsResponse {
    person: Person
    interviews: Interview[]
    answers: Milestone[]
    questions: InterviewQuestion[]
}

export interface GetFamilyInterviewsRequest {
    today: string
}

export interface GetFamilyInterviewsResponse {
    people: FamilyInterviewRow[]
}

export interface CompareInterviewAnswersRequest {
    questionId: number
    personIds: number[]
}

export interface CompareInterviewAnswersResponse {
    question: InterviewQuestion
    questions: InterviewQuestion[]
    rows: CompareRow[]
}

export interface PreviewInterviewImportRequest {
    personId: number
    text: string
    csv: boolean
}

export interface PreviewInterviewImportResponse {
    proposals: ImportProposal[]
    questions: InterviewQuestion[]
}

export interface ImportInterviewsRequest {
    personId: number
    interviews: HistoricalInterview[]
}

export interface ImportInterviewsResponse {
    interviews: Interview[]
}

export interface SaveHistoricalInterviewRequest {
    personId: number
    interview: HistoricalInterview
}

export interface ListActivitiesRequest {
    familyId: number
}

export interface ListActivitiesResponse {
    familyId: number
    activities: Activity[]
}

export interface CreateActivityRequest {
    familyId: number
    name: string
    kind: string
}

export interface ActivityResponse {
    activity: Activity
}

export interface UpdateActivityRequest {
    id: number
    name: string
    kind: string
}

export interface ActivityIdRequest {
    id: number
}

export interface DeleteResponse {
    success: boolean
}

export interface ListSeasonsRequest {
    activityId: number
}

export interface ListSeasonsResponse {
    activityId: number
    seasons: Season[]
}

export interface CreateSeasonRequest {
    activityId: number
    name: string
    startDate: string | null
    endDate: string | null
    notes: string
}

export interface SeasonResponse {
    season: Season
}

export interface UpdateSeasonRequest {
    id: number
    name: string
    startDate: string | null
    endDate: string | null
    notes: string
}

export interface SeasonIdRequest {
    id: number
}

export interface CreateEventRequest {
    noncompetitive: boolean | null
    seasonId: number
    name: string
    host: string
    location: string
    startDate: string | null
    endDate: string | null
    notes: string
}

export interface EventResponse {
    event: Event
}

export interface UpdateEventRequest {
    noncompetitive: boolean | null
    id: number
    name: string
    host: string
    location: string
    startDate: string | null
    endDate: string | null
    notes: string
}

export interface EventIdRequest {
    id: number
}

export interface CreateEntryRequest {
    productionRun: ProductionRunInput | null
    roles: Record<number, string>
    seasonId: number
    name: string
    format: string
    style: string
    division: string
    level: string
    notes: string
    personIds: number[]
}

export interface EntryResponse {
    event: Event | null
    entry: EntryView
}

export interface UpdateEntryRequest {
    personIds: number[]
    roles: Record<number, string>
    id: number
    name: string
    format: string
    style: string
    division: string
    level: string
    notes: string
}

export interface EntryIdRequest {
    id: number
}

export interface SetEntryRosterRequest {
    roles: Record<number, string>
    entryId: number
    personIds: number[]
}

export interface CreateAppearanceRequest {
    eventId: number
    entryId: number
    occurredAt: string | null
    notes: string
    matchup: MatchupInput | null
}

export interface AppearanceResponse {
    appearance: AppearanceView
}

export interface UpdateAppearanceRequest {
    id: number
    occurredAt: string | null
    notes: string
    matchup: MatchupInput | null
}

export interface AppearanceIdRequest {
    id: number
}

export interface SetAppearanceResultsRequest {
    appearanceId: number
    results: ResultInput[]
}

export interface SaveAppearanceRequest {
    id: number
    eventId: number
    entryId: number
    occurredAt: string | null
    notes: string
    matchup: MatchupInput | null
    results: ResultInput[]
    photoIds: number[]
}

export interface GetActivitySyncSupportRequest {
}

export interface GetActivitySyncSupportResponse {
    mutationVersion: number
}

export interface SyncSaveAppearanceRequest {
    mutationId: string
    expectedRevision: number | null
    appearance: SaveAppearanceRequest
}

export interface AppearanceMutationResponse {
    status: string
    appearanceId: number
    revision: number
    appearance: AppearanceView | null
    code: string
    message: string
}

export interface SyncDeleteAppearanceRequest {
    mutationId: string
    id: number
    expectedRevision: number | null
}

export interface GetSeasonOverviewRequest {
    seasonId: number
}

export interface GetSeasonOverviewResponse {
    activity: Activity
    season: Season
    events: Event[]
    entries: EntryView[]
    appearances: AppearanceView[]
}

export interface GetEventDetailRequest {
    eventId: number
}

export interface GetEventDetailResponse {
    event: Event
    season: SeasonSummary
    photoIds: number[]
    media: MediaRef[]
    appearances: AppearanceDetail[]
    activity: Activity
    events: Event[]
    entries: EntryView[]
}

export interface GetEntryHistoryRequest {
    entryId: number
}

export interface GetEntryHistoryResponse {
    entry: EntryView
    season: SeasonSummary
    appearances: AppearanceDetail[]
}

export interface GetPersonSeasonRequest {
    personId: number
    seasonId: number
}

export interface GetPersonSeasonResponse {
    personId: number
    seasonId: number
    seasons: SeasonSummary[]
    entries: EntryView[]
    appearances: AppearanceDetail[]
}

export interface ListActivityVocabularyRequest {
    activityId: number
}

export interface ListActivityVocabularyResponse {
    activityId: number
    adjudications: string[]
    awards: string[]
    categories: string[]
    styles: string[]
    divisions: string[]
    levels: string[]
    formats: string[]
    hosts: string[]
}

export interface GetActivitiesHomeRequest {
    familyId: number
}

export interface GetActivitiesHomeResponse {
    familyId: number
    activities: Activity[]
    seasons: HomeSeason[]
}

export interface SetAppearancePhotosRequest {
    appearanceId: number
    photoIds: number[]
}

export interface SetEventPhotosRequest {
    eventId: number
    photoIds: number[]
}

export interface SetEventPhotosResponse {
    eventId: number
    photoIds: number[]
    media: MediaRef[]
}

export interface CreateRecapLinkRequest {
    eventId: number
    expiresInDays: number
    recap: RecapInput
}

export interface CreateRecapLinkResponse {
    link: RecapLinkView
    url: string
}

export interface ListRecapLinksRequest {
    eventId: number
}

export interface ListRecapLinksResponse {
    links: RecapLinkView[]
}

export interface RevokeRecapLinkRequest {
    id: number
}

export interface GetRecapRequest {
    token: string
}

export interface GetRecapResponse {
    recap: PublishedRecap
    createdAt: string
}

export interface GetRecapVideoPlaybackRequest {
    token: string
    index: number
}

export interface GetRecapVideoPlaybackResponse {
    status: string
    playbackUrl: string
    mimeType: string
    expiresAt: string
}

export interface GetRecapHighlightPlaybackRequest {
    token: string
    index: number
}

export interface PreviewRecapLinkRequest {
    eventId: number
    recap: RecapInput
}

export interface PreviewRecapLinkResponse {
    recap: PublishedRecap
}

export interface GetFamilyPageSettingsRequest {
    familyId: number
}

export interface FamilyPageSettingsResponse {
    familyId: number
    canEdit: boolean
    published: boolean
    url: string
    publishedAt: string | null
    publishedByName: string
    settings: FamilyPageSettings
    people: FamilyPagePerson[]
}

export interface PublishFamilyPageRequest {
    familyId: number
    settings: FamilyPageSettings
}

export interface UnpublishFamilyPageRequest {
    familyId: number
}

export interface GetPublicFamilyPageRequest {
    slug: string
}

export interface GetPublicFamilyPageResponse {
    page: PublicFamilyPage
}

export interface CreateTagRequest {
    name: string
    color: string
    familyId: number
    autoPhrase: string
}

export interface CreateTagResponse {
    tag: Tag
}

export interface UpdateTagRequest {
    id: number
    name: string
    color: string
    autoPhrase: string | null
}

export interface UpdateTagResponse {
    tag: Tag
}

export interface DeleteTagRequest {
    id: number
}

export interface DeleteTagResponse {
}

export interface ListTagsRequest {
}

export interface ListTagsResponse {
    tags: Tag[]
}

export interface SendMessageRequest {
    content: string
    clientMessageId: string
    familyId: number
}

export interface SendMessageResponse {
    message: ChatMessage
}

export interface GetChatMessagesRequest {
    limit: number | null
    offset: number | null
    familyId: number
}

export interface GetChatMessagesResponse {
    messages: ChatMessage[]
}

export interface DeleteMessageRequest {
    id: number
}

export interface DeleteMessageResponse {
    success: boolean
}

export interface GetPhotoRequest {
    id: number
}

export interface GetPhotoResponse {
    image: Image
    people: Person[]
    place: PhotoPlace | null
    suggestions: SuggestedTag[]
}

export interface UpdatePhotoRequest {
    id: number
    title: string
    description: string
    tagIds: number[] | null
    addPersonIds: number[]
    recordTime: RecordTime | null
}

export interface UpdatePhotoResponse {
    image: Image
}

export interface DeletePhotoRequest {
    id: number
}

export interface DeletePhotoResponse {
    success: boolean
}

export interface GetPhotoStatusRequest {
    id: number
}

export interface GetPhotoStatusResponse {
    status: number
}

export interface ListFamilyPhotosRequest {
    personId: number
    limit: number
    cursor: string
    personIds: number[]
    tagIds: number[]
    dateFrom: string
    dateTo: string
    placeKey: string
    collapseSimilar: boolean
    query: string
    exactDatesOnly: boolean
}

export interface ListFamilyPhotosResponse {
    photos: PhotoWithPeople[]
    nextCursor: string
    matchedPersonIds: number[]
    searchMode: string
    facesEnabled: boolean
    suggestionsEnabled: boolean
}

export interface AddPeopleToPhotoRequest {
    photoId: number
    personIds: number[]
}

export interface AddPeopleToPhotoResponse {
    success: boolean
    people: Person[]
}

export interface RemovePersonFromPhotoRequest {
    photoId: number
    personId: number
}

export interface RemovePersonFromPhotoResponse {
    success: boolean
}

export interface UpdatePhotoTagsRequest {
    photoId: number
    tagIds: number[]
}

export interface UpdatePhotoTagsResponse {
}

export interface GetVideoSupportRequest {
    familyId: number
}

export interface GetVideoSupportResponse {
    enabled: boolean
    reason: string
    maxBytes: number
    maxDurationSeconds: number
    contentTypes: string[]
    multipartThreshold: number
}

export interface BeginVideoUploadRequest {
    familyId: number
    personIds: number[]
    filename: string
    preferMultipart: boolean
    contentType: string
    size: number
    title: string
    description: string
    fallbackDate: string
}

export interface BeginVideoUploadResponse {
    uploadId: number
    upload: UploadInstructions
    multipart: boolean
}

export interface CompleteVideoUploadRequest {
    uploadId: number
}

export interface ResumeVideoUploadResponse {
    partBytes: number
    missing: VideoUploadPart[]
}

export interface CompleteVideoUploadResponse {
    image: Image
}

export interface CancelVideoUploadRequest {
    uploadId: number
}

export interface SetFamilyVideoEnabledRequest {
    familyId: number
    enabled: boolean
}

export interface GetVideoPlaybackRequest {
    id: number
}

export interface GetVideoPlaybackResponse {
    status: number
    playbackUrl: string
    mimeType: string
    downloadUrl: string
    originalFilename: string
    expiresAt: string
    processingError: string
}

export interface VideoProcessingStats {
    available: boolean
    reason: string
    isRunning: boolean
    queueLength: number
    processed: number
    rejected: number
    failed: number
    lastError: string
    lastErrorAt: string
    recentAttempts: VideoAttempt[]
}

export interface RetryFailedVideosResponse {
    queued: number
}

export interface GetVideoTranscriptRequest {
    id: number
}

export interface GetVideoTranscriptResponse {
    available: boolean
    status: TranscriptStatus
    pending: boolean
    automatic: boolean
    language: string
    segments: TranscriptSegment[]
    canEdit: boolean
    captionUrl: string
}

export interface VideoMetadataSuggestions {
    title: string
    tagIds: number[]
    people: VideoPersonSuggestion[]
}

export interface UpdateVideoTranscriptRequest {
    id: number
    texts: string[]
}

export interface GetFaceReviewRequest {
}

export interface GetFaceReviewResponse {
    enabled: boolean
    groups: FaceGroup[]
    autoTagged: PhotoFace[]
    families: FaceReviewFamily[]
    unknownCount: number
    autoCount: number
}

export interface GetFaceReviewCountRequest {
}

export interface GetFaceReviewCountResponse {
    enabled: boolean
    unknownCount: number
    autoCount: number
}

export interface GetPhotoFacesRequest {
    photoId: number
}

export interface GetPhotoFacesResponse {
    faces: PhotoFace[]
    people: Person[]
    canLabel: boolean
}

export interface AssignFacesRequest {
    faceIds: number[]
    personId: number
}

export interface AssignFacesResponse {
    assigned: number
    autoTagged: number
    skipped: number
}

export interface FaceIdsRequest {
    faceIds: number[]
}

export interface FaceIdsResponse {
    updated: number
}

export interface ListFamilyPlacesRequest {
    familyId: number
}

export interface ListFamilyPlacesResponse {
    places: FamilyPlaceWithCount[]
}

export interface SaveFamilyPlaceRequest {
    id: number
    photoId: number
    name: string
    radiusMeters: number
}

export interface SaveFamilyPlaceResponse {
    place: FamilyPlace
}

export interface DeleteFamilyPlaceRequest {
    id: number
}

export interface ListPhotoPlacesResponse {
    places: PlaceCount[]
}

export interface SearchRequest {
    query: string
    ignore: string[]
    limit: number
}

export interface SearchResponse {
    query: string
    understood: SearchUnderstood
    people: Person[]
    moments: Milestone[]
    momentCount: number
    interviews: Interview[]
    photos: PhotoWithPeople[]
    morePhotos: boolean
    tags: Tag[]
    places: PhotoPlace[]
    activities: ActivityHit[]
    books: BookSummary[]
    searchMode: string
}

export interface GetTagSuggestionsResponse {
    enabled: boolean
    groups: SuggestionGroup[]
    total: number
    videos: Image[]
}

export interface SuggestionIdsRequest {
    ids: number[]
}

export interface SuggestionIdsResponse {
    updated: number
}

export interface SuggestMilestoneCategoryRequest {
    description: string
    personId: number
}

export interface SuggestMilestoneCategoryResponse {
    category: string
}

export interface SuggestMilestonePhotosRequest {
    personId: number
    description: string
    recordTime: RecordTime
    excludeIds: number[]
}

export interface SuggestMilestonePhotosResponse {
    photoIds: number[]
    ranked: boolean
}

export interface GetMilestoneMatchesRequest {
    milestoneId: number
}

export interface GetMilestoneMatchesResponse {
    ageMonths: number
    matches: MilestoneMatch[]
}

export interface GetPersonPhotoInsightsRequest {
    personId: number
}

export interface GetPersonPhotoInsightsResponse {
    growingUp: PortraitPhoto[]
    oftenWith: OftenWith[]
    header: PortraitPhoto | null
}

export interface GetDashboardRequest {
    today: string
}

export interface GetDashboardResponse {
    today: string
    people: Person[]
    canChoosePeople: boolean
    relations: Relation[]
    families: FamilyLabel[]
    nudges: DashboardNudge[]
    seasons: DashboardSeason[]
    onThisDay: DashboardYear[]
    recent: DashboardRecent
}

export interface ListOpenEventsRequest {
    today: string
}

export interface ListOpenEventsResponse {
    events: OpenEvent[]
}

export interface GetMemoriesRequest {
    today: string
    seed: number
    seen: string[]
    limit: number
    kinds: string[]
    personId: number
    recentlyAdded: boolean
    home: boolean
}

export interface GetMemoriesResponse {
    memories: Memory[]
    recentlyAdded: Memory[]
}

export interface GetSameAgeRequest {
    includeAvailableAges: boolean
    details: boolean
    ageMonths: number | null
    fromPersonId: number
    today: string
    immediateOnly: boolean
}

export interface GetSameAgeResponse {
    availableAges: SameAgeOption[]
    portraitAges: SameAgeOption[]
    peopleCount: number
    ageMonths: number
    fromPersonId: number
    maxAgeMonths: number
    moreFamilyCount: number
    rows: SameAgeRow[]
}

export interface ListBooksRequest {
    familyId: number
}

export interface ListBooksResponse {
    books: BookSummary[]
    canEdit: boolean
}

export interface GetBookSourcesRequest {
    personIds: number[]
    preset: string
    startDate: string
    endDate: string
}

export interface GetBookSourcesResponse {
    sources: BookSources
    startDate: string
    endDate: string
}

export interface GetBookRequest {
    id: number
}

export interface GetBookResponse {
    book: Book
    sources: BookSources
    canEdit: boolean
    now: string
}

export interface CreateBookRequest {
    personIds: number[]
    preset: string
    startDate: string
    endDate: string
    content: BookContent
}

export interface BookResponse {
    book: Book
}

export interface UpdateBookRequest {
    id: number
    revision: number
    content: BookContent
}

export interface DeleteBookRequest {
    id: number
}

export interface DeleteBookResponse {
}

export interface ListVideoClipsRequest {
    videoId: number
}

export interface ListVideoClipsResponse {
    clips: VideoClip[]
    people: ClipPersonChoice[]
}

export interface CreateVideoClipRequest {
    videoId: number
    startMs: number
    endMs: number
    posterMs: number
    title: string
    personIds: number[]
    posterFocus: Focus | null
}

export interface VideoClipResponse {
    clip: VideoClip
}

export interface UpdateVideoClipRequest {
    id: number
    revision: number
    startMs: number
    endMs: number
    posterMs: number
    title: string
    personIds: number[]
    posterFocus: Focus | null
}

export interface DeleteVideoClipRequest {
    id: number
    revision: number
}

export interface DeleteVideoClipResponse {
}

export interface EventHighlightsRequest {
    eventId: number
}

export interface EventHighlightsResponse {
    eventId: number
    show: EventHighlightSet
    people: EventHighlightSet[]
    clips: VideoClip[]
}

export interface SetHighlightsRequest {
    eventId: number
    personId: number
    revision: number
    clipIds: number[]
}

export interface SetHighlightsResponse {
    highlights: EventHighlightSet
}

export interface ImportDataRequest {
    jsonData: string
    filterFamilyIds: number[]
    filterPersonIds: number[]
    previewOnly: boolean
    importMilestones: boolean
    importActivities: boolean
    dryRun: boolean
    familyId: number
}

export interface ImportDataResponse {
    sections: ImportSection[]
    errors: string[]
    warnings: string[]
    personIdMapping: Record<number, number>
    availableFamilyIds: number[]
    availablePeople: ImportPerson[]
    matchedPeople: PersonMatch[]
}

export interface BeginArchiveImportRequest {
    familyId: number
    filename: string
    size: number
}

export interface BeginArchiveImportResponse {
    importId: number
    upload: UploadInstructions
}

export interface CompleteArchiveImportRequest {
    importId: number
    options: ImportDataRequest
}

export interface ArchiveImportStatus {
    importId: number
    state: string
    previewOnly: boolean
    dryRun: boolean
    records: number
    media: number
    stagedMedia: number
    result: ImportDataResponse | null
    error: string
}

export interface GetArchiveImportStatusRequest {
    importId: number
}

export interface GetArchiveExportSizesRequest {
    familyId: number
}

export interface GetArchiveExportSizesResponse {
    recordsBytes: number
    everythingBytes: number
    photos: number
    videos: number
}

export interface ListAllUsersResponse {
    users: AdminUserInfo[]
}

export interface SetFamilyStorageQuotaRequest {
    familyId: number
    quotaGB: number
}

export interface GetPhotoStatsRequest {
}

export interface GetPhotoStatsResponse {
    totalPhotos: number
    totalVideos: number
    processedPhotos: number
    pendingPhotos: number
    analysisPending: number
    analysisAnalyzing: number
    analysisDone: number
    analysisFailed: number
    analysisOutdated: number
    autoTaggedCount: number
    personsWithFace: number
    facesDetected: number
    facesUnknown: number
    facesConfirmed: number
    featuresCurrent: number
    featuresPending: number
    featuresQueue: number
    withLocation: number
    similarGroups: number
    embeddingsCurrent: number
    embeddingsPending: number
    visionQueue: number
    visionStatus: string
    videoFramesDone: number
    videoFramesQueue: number
}

export interface ReprocessAllPhotosRequest {
}

export interface ReprocessAllPhotosResponse {
    queued: number
}

export interface ProcessingStats {
    queueLength: number
    isRunning: boolean
    processed: number
    failed: number
    lastProcessedAt: string
    lastError: string
    lastErrorAt: string
    recentAttempts: PhotoAttempt[]
}

export interface AnalysisWorkerStats {
    queueLength: number
    isRunning: boolean
}

export interface ReanalyzeAllPhotosRequest {
}

export interface ReanalyzeAllPhotosResponse {
    queued: number
    skipped: number
}

export interface CheckPhotoConsistencyRequest {
}

export interface PhotoConsistencyReport {
    checkedAt: string
    durationMs: number
    totalImages: number
    presentCount: number
    missingCount: number
    orphanCount: number
    orphanBytes: number
    missing: MissingOriginal[]
    orphans: OrphanOriginal[]
    listLimit: number
    orphanScanErr: string
    videosChecked: number
    videosMissing: MissingOriginal[]
}

export interface GetLogFilesResponse {
    files: LogFileInfo[]
}

export interface GetLogContentRequest {
    filename: string
    level: string
    category: string
    httpStatus: string
    search: string
    sinceHours: number
    limit: number
    offset: number
    minDuration: number | null
    sortBy: string
    sortDesc: boolean | null
}

export interface GetLogContentResponse {
    entries: PublicLogEntry[]
    totalLines: number
    hasMore: boolean
    filesSearched: string[]
}

export interface LookupLogReferenceRequest {
    reference: string
    context: number
}

export interface LookupLogReferenceResponse {
    found: boolean
    file: string
    entry: PublicLogEntry
    before: PublicLogEntry[]
    after: PublicLogEntry[]
    filesSearched: string[]
}

export interface GetLogStatsResponse {
    stats: LogStats
}

export interface GetPushStatusResponse {
    config: APNsConfigInfo
    stats: PushWorkerStats
    issues: PushConfigIssue[]
    totalDevices: number
    activeDevices: number
    inactiveDevices: number
}

export interface ListPushDevicesResponse {
    devices: AdminPushDevice[]
}

export interface SendTestPushRequest {
    userId: number
    message: string
}

export interface SendTestPushResponse {
    queued: boolean
    deviceCount: number
    targetName: string
}

export interface ListSeedRunsResponse {
    runs: SeedRunInfo[]
    defaultDomain: string
    maxScale: number
}

export interface CreateSeedDataRequest {
    password: string
    emailDomain: string
    scale: number
}

export interface CreateSeedDataResponse {
    run: SeedRunInfo
    accounts: SeedAccountInfo[]
    people: number
    milestones: number
    measurements: number
    chatMessages: number
}

export interface RemoveSeedDataRequest {
    runId: number
    confirmValue: string
}

export interface RemoveSeedDataResponse {
    removedEmails: string[]
    skippedEmails: string[]
    destroyedFamilies: number
    survivingFamilies: number
    deletedPhotos: number
}

export interface AnalyticsOverviewResponse {
    totalUsers: number
    totalFamilies: number
    totalPhotos: number
    totalMilestones: number
    activeUsers7d: number
    activeUsers30d: number
    newUsers7d: number
    newUsers30d: number
    recentActivity: ActivitySummary[]
    systemHealth: SystemHealthSummary
}

export interface UserAnalyticsResponse {
    registrationTrends: DataPoint[]
    loginActivityTrends: DataPoint[]
    familySizeDistribution: DistributionPoint[]
    userEngagement: EngagementMetrics
    topActiveFamilies: FamilyActivity[]
}

export interface ContentAnalyticsResponse {
    photoUploadTrends: DataPoint[]
    milestonesByCategory: DistributionPoint[]
    contentPerFamily: FamilyContentStats[]
    photoFormats: DistributionPoint[]
    averagePhotosPerPerson: number
    averageMilestonesPerPerson: number
}

export interface SystemAnalyticsResponse {
    storageUsage: StorageMetrics
    processingMetrics: ProcessingMetrics
    photoFailures: PhotoFailureReport
}

export interface SystemHealthResponse {
    healthy: boolean
    releaseBuild: boolean
    configIssues: ConfigProblem[]
    logs: LogProblems
    photos: PhotoProblems
    videos: VideoProblems
    push: PushProblems
    mail: MailProblems
    host: HostProblems
    backups: BackupProblems
}

export interface ReviewLogFailuresRequest {
    through: string
}

export interface WeeklyDigestResponse {
    since: string
    windowDays: number
    photos: number
    milestones: number
    interviews: number
    answers: number
    measurements: number
    messages: number
    people: DigestPerson[]
    accounts: number
    absent: number
    quiet: boolean
}

export interface HostMetricsResponse {
    configured: boolean
    available: boolean
    error: string
    collectedAt: string
    system: HostSystem
    app: HostApp
}

export interface RequeueStuckPhotosRequest {
}

export interface RequeueStuckPhotosResponse {
    queued: number
}

export interface RevokeUserSessionsRequest {
    userId: number
}

export interface RevokeUserSessionsResponse {
    revoked: number
}

export interface VerifyBackupPathRequest {
}

export interface VerifyBackupPathResponse {
    ok: boolean
    detail: string
    status: number
    declaredBytes: number
    receivedBytes: number
    durationMs: number
    checkedAt: string
    cached: boolean
}

export interface GetMailStatsRequest {
}

export interface MailWorkerStats {
    queueLength: number
    isRunning: boolean
    sent: number
    failed: number
    lastSentAt: string
    lastError: string
    lastErrorAt: string
    recentAttempts: MailAttempt[]
}

export interface ResendPasswordResetRequest {
    userId: number
}

export interface ResendPasswordResetResponse {
    email: string
    queued: boolean
    detail: string
    invalidatedPrevious: boolean
    expiresAt: string
}

export interface VerifyEmailRequest {
    token: string
}

export interface VerifyEmailResponse {
    success: boolean
    error: string
}

export interface ResendVerificationResponse {
    success: boolean
    error: string
}

export interface DiagnosticsResponse {
    version: string
    commit: string
    buildTime: string
    release: boolean
    goVersion: string
    startedAt: string
    uptimeSeconds: number
    photoQueue: number
    photoRunning: boolean
    analysisQueue: number
    analysisFaces: boolean
    mailQueue: number
    pushConfigured: boolean
}

export interface RegisterPushDeviceRequest {
    token: string
    platform: string
    environment: string
    bundleId: string
}

export interface RegisterPushDeviceResponse {
    success: boolean
}

export interface UnregisterPushDeviceRequest {
    token: string
}

export interface UnregisterPushDeviceResponse {
    success: boolean
}

export interface NotificationPreferencesResponse {
    chatEnabled: boolean
    showMessageText: boolean
}

export interface UpdateNotificationPreferencesRequest {
    chatEnabled: boolean
    showMessageText: boolean
}

export interface UpdateNotificationPreferencesResponse {
    preferences: NotificationPreferencesResponse
}

export interface CheckMobileVersionRequest {
    platform: string
    appVersion: string
}

export interface CheckMobileVersionResponse {
    status: string
    minimumVersion: string
    latestVersion: string
    updateUrl: string
    updateMessage: string
}

export interface AdminGetMobileVersionsResponse {
    platforms: AdminMobileVersionPlatform[]
}

export interface AdminSetMobileVersionRequest {
    platform: string
    minimumVersion: string
    latestVersion: string
    updateUrl: string
    updateMessage: string
}

export interface AdminSetMobileVersionResponse {
    success: boolean
}

export interface FamilyRef {
    id: number
    name: string
    role: AccessLevel
    isPrimary: boolean
}

export interface FamilyInfo {
    id: number
    name: string
    inviteCode: string
    role: AccessLevel
    isPrimary: boolean
}

export interface InviteClaim {
    personId: number
    name: string
}

export interface FamilyMemberView {
    userId: number
    name: string
    email: string
    role: AccessLevel
    joinedAt: string
    isOwner: boolean
    isSelf: boolean
    personId: number
}

export interface FamilyLinkView {
    id: number
    fromFamilyId: number
    fromFamilyName: string
    toFamilyId: number
    toFamilyName: string
    kind: string
    access: AccessLevel
    scopes: LinkScopes
    status: LinkStatus
    createdAt: string
    outgoing: boolean
    sharedCount: number
}

export interface LinkScopes {
    people: boolean
    milestones: boolean
    photos: boolean
    growth: boolean
    activities: boolean
}

export interface SharedRosterRef {
    familyId: number
    familyName: string
    relationship: string
}

export interface ShareTargetRef {
    familyId: number
    familyName: string
    kind: string
}

export interface BirthDetails {
    birthTime: string | null
    birthPlace: string | null
    birthWeight: CheckupValue | null
    birthLength: CheckupValue | null
}

export interface StatedDate {
    kind: string
    value: string
}

export interface DeathDetails {
    died: boolean | null
    statedDeath: StatedDate | null
}

export interface CheckupValue {
    value: number
    unit: string
}

export interface Person {
    id: number
    familyId: number
    name: string
    gender: GenderType
    birthday: string
    statedBirth: StatedDate
    died: boolean
    statedDeath: StatedDate
    age: string
    profilePhotoId: number
    profileCropX: number
    profileCropY: number
    profileCropScale: number
    isPregnancy: boolean
    birthTime: string
    birthPlace: string
    relationship: string
    extended: boolean
}

export interface HouseholdPeople {
    familyId: number
    name: string
    personIds: number[]
    extendedIds: number[]
}

export interface GrowthData {
    id: number
    personId: number
    familyId: number
    measurementType: MeasurementType
    value: number
    unit: string
    measurementDate: string
    createdAt: string
    createdBy: number
    recordedBy: string
}

export interface Milestone {
    id: number
    personId: number
    familyId: number
    description: string
    category: string
    context: string
    milestoneDate: string
    createdAt: string
    photoIds: number[]
    tagIds: number[]
    interviewId: number
    questionId: number
    recordTime: RecordTime
    note: string
    createdBy: number
    recordedBy: string
}

export interface Image {
    id: number
    familyId: number
    ownerUserId: number
    originalFilename: string
    mimeType: string
    fileSize: number
    width: number
    height: number
    filePath: string
    title: string
    description: string
    photoDate: string
    createdAt: string
    status: number
    analysisStatus: number
    tagIds: number[]
    mediaKind: MediaKind
    durationMs: number
    videoCodec: string
    audioCodec: string
    processingError: string
    recordTime: RecordTime
}

export interface Interview {
    id: number
    familyId: number
    personId: number
    date: string
    title: string
    source: string
    status: string
    questionIds: number[]
    skippedIds: number[]
    photoId: number
    notes: string
    createdAt: string
    completedAt: string
    version: number
}

export interface Relation {
    id: number
    fromId: number
    toId: number
    kind: RelationKind
}

export interface FamilyLabel {
    id: number
    name: string
}

export interface FamilyTimelineItem {
    person: Person
    growthData: GrowthData[]
    milestones: Milestone[]
    photos: Image[]
    interviews: Interview[]
}

export interface TimelineAppearance {
    detail: AppearanceDetail
    personIds: number[]
}

export interface RelationView {
    id: number
    personId: number
    personName: string
    label: string
    stored: boolean
}

export interface RelationLabelEntry {
    personId: number
    label: string
    group: string
}

export interface RecordTime {
    version: number
    meaning: string
    basis: string
    precision: string
    estimated: boolean
    from: string
    to: string
    around: string
    anchorPersonId: number
    ageYears: number
    ageMonths: number
    ageToYears: number
    source: string
    note: string
    changedBy: number
    changedAt: string
    start: string
    end: string
    resolved: boolean
    rangeEstimated: boolean
    resolverVersion: number
}

export interface InterviewCadence {
    kind: string
    month: number
}

export interface InterviewQuestion {
    id: number
    familyId: number
    text: string
    section: string
    position: number
    minAgeYears: number
    maxAgeYears: number
    defaultKey: string
    archived: boolean
    oneOff: boolean
    createdAt: string
}

export interface QuestionUsage {
    interviews: number
    answers: number
}

export interface InterviewQuestionInput {
    id: number
    text: string
    section: string
    minAgeYears: number
    maxAgeYears: number
    defaultKey: string
    archived: boolean
}

export interface PreviousAnswer {
    interviewId: number
    milestoneId: number
    date: string
    ageYears: number
    text: string
    note: string
}

export interface FamilyInterviewRow {
    person: Person
    last: Interview
    count: number
    inProgress: Interview
    answered: number
    due: boolean
    child: boolean
}

export interface CompareRow {
    person: Person
    answers: PreviousAnswer[]
}

export interface ImportProposal {
    header: string
    date: string
    ageYears: number
    rows: ImportRow[]
}

export interface HistoricalInterview {
    recordTime: RecordTime | null
    title: string
    notes: string
    answers: ImportAnswer[]
}

export interface Activity {
    id: number
    familyId: number
    name: string
    kind: string
    createdAt: string
}

export interface Season {
    id: number
    activityId: number
    familyId: number
    name: string
    startDate: string
    endDate: string
    notes: string
    createdAt: string
}

export interface Event {
    noncompetitive: boolean
    id: number
    seasonId: number
    familyId: number
    name: string
    host: string
    location: string
    startDate: string
    endDate: string
    notes: string
    createdAt: string
}

export interface ProductionRunInput {
    startDate: string | null
    endDate: string | null
    location: string
}

export interface EntryView {
    roles: Record<number, string>
    entry: Entry
    personIds: number[]
}

export interface MatchupInput {
    round: string
    opponent: string
    outcome: string
    scoreFor: number | null
    scoreAgainst: number | null
}

export interface AppearanceView {
    appearance: Appearance
    results: Result[]
    photoIds: number[]
    media: MediaRef[]
}

export interface ResultInput {
    kind: string
    label: string
    rank: number | null
    outOf: number | null
    category: string
    score: number | null
    personId: number | null
    notes: string
}

export interface SeasonSummary {
    id: number
    name: string
    kind: string
    startDate: string
    endDate: string
}

export interface MediaRef {
    id: number
    mediaKind: MediaKind
    status: number
}

export interface AppearanceDetail {
    appearance: Appearance
    results: Result[]
    photoIds: number[]
    media: MediaRef[]
    entry: Entry
    event: EventSummary
}

export interface HomeSeason {
    season: Season
    events: HomeEvent[]
    entries: EntryView[]
}

export interface RecapInput {
    introduction: string
    showsNames: boolean
    isSnapshot: boolean
    routines: RecapRoutineInput[]
    mediaIds: number[]
    previewMediaId: number
    previewClipId: number
    groupBy: string
    sortByPlacement: boolean
    coverFocus: Focus | null
    includesShowHighlights: boolean
    highlightPersonIds: number[]
    showsPortraits: boolean
    allowsDownloads: boolean
}

export interface RecapLinkView {
    id: number
    createdAt: string
    expiresAt: string | null
    expired: boolean
    createdByName: string
    canRevoke: boolean
    routineCount: number
    isSnapshot: boolean
    allowsDownloads: boolean
    snapshotLabel: string
}

export interface PublishedRecap {
    introduction: string
    kind: string
    noncompetitive: boolean
    eventName: string
    seasonName: string
    startDay: string
    endDay: string
    location: string
    host: string
    isSnapshot: boolean
    routines: PublishedRoutine[]
    groupBy: string
    sortByPlacement: boolean
    cover: RecapMedia | null
    media: RecapMedia[]
    highlights: RecapHighlight[]
    peopleHighlights: RecapPersonHighlights[]
    people: RecapPerson[]
}

export interface FamilyPageSettings {
    slug: string
    indexable: boolean
    title: string
    intro: string
    members: FamilyPageMemberSettings[]
    photoIds: number[]
}

export interface FamilyPagePerson {
    id: number
    name: string
    ageYears: number | null
    profilePhotoId: number
    profileCropX: number
    profileCropY: number
    profileCropScale: number
}

export interface PublicFamilyPage {
    title: string
    intro: string
    members: PublicFamilyPageMember[]
    photoUrls: string[]
}

export interface Tag {
    id: number
    familyId: number
    name: string
    color: string
    createdAt: string
    autoPhrase: string
}

export interface ChatMessage {
    id: number
    familyId: number
    userId: number
    userName: string
    content: string
    createdAt: string
    clientMessageId: string
}

export interface PhotoPlace {
    key: string
    name: string
    familyPlaceId: number
    latitude: number
    longitude: number
}

export interface SuggestedTag {
    id: number
    label: string
    color: string
}

export interface PhotoWithPeople {
    image: Image
    people: Person[]
    similar: number[]
    match: MediaMatch | null
    clipCount: number
}

export interface UploadInstructions {
    url: string
    method: string
    headers: Record<string, string>
    expiresAt: string
}

export interface VideoUploadPart {
    number: number
    url: string
}

export interface VideoAttempt {
    time: string
    imageId: number
    outcome: string
    durationMs: number
    reason: string
}

export interface TranscriptSegment {
    startMs: number
    endMs: number
    text: string
    confidence: number
}

export interface VideoPersonSuggestion {
    id: number
    name: string
}

export interface FaceGroup {
    familyId: number
    faces: PhotoFace[]
    suggestedPersonId: number
    suggestionDistance: number
}

export interface PhotoFace {
    id: number
    photoId: number
    familyId: number
    personId: number
    status: number
    distance: number
    box: FaceBox
    createdAt: string
    frameMs: number
    frameCount: number
}

export interface FaceReviewFamily {
    familyId: number
    name: string
    people: Person[]
}

export interface FamilyPlaceWithCount {
    place: FamilyPlace
    photoCount: number
}

export interface FamilyPlace {
    id: number
    familyId: number
    name: string
    latitude: number
    longitude: number
    radiusMeters: number
    createdAt: string
}

export interface PlaceCount {
    key: string
    name: string
    count: number
}

export interface SearchUnderstood {
    personIds: number[]
    ageFromMonth: number | null
    ageToMonth: number | null
    ageLabel: string
    year: number
    month: number
    category: string
    tagIds: number[]
    text: string
}

export interface ActivityHit {
    kind: string
    id: number
    name: string
    detail: string
    date: string
}

export interface BookSummary {
    id: number
    personIds: number[]
    personNames: string[]
    preset: string
    title: string
    startDate: string
    endDate: string
    coverPhotoId: number
    updatedAt: string
}

export interface SuggestionGroup {
    key: string
    label: string
    tagId: number
    color: string
    familyId: number
    suggestions: TagSuggestion[]
}

export interface MilestoneMatch {
    person: Person
    milestone: Milestone
    ageMonths: number
}

export interface PortraitPhoto {
    photoId: number
    box: FaceBox
    date: string
    ageMonths: number
    year: number
}

export interface OftenWith {
    person: Person
    count: number
    lastDate: string
}

export interface DashboardNudge {
    kind: string
    key: string
    text: string
    personId: number
    count: number
    interviewId: number
}

export interface DashboardSeason {
    season: SeasonSummary
    activityName: string
    event: EventSummary | null
    eventTiming: string
    canContribute: boolean
    canAddResults: boolean
}

export interface DashboardYear {
    yearsAgo: number
    photos: Image[]
    milestones: Milestone[]
    interviews: Interview[]
}

export interface DashboardRecent {
    from: string
    photos: PhotoWithPeople[]
    milestones: Milestone[]
    growth: GrowthData[]
    interviews: Interview[]
}

export interface OpenEvent {
    event: EventSummary
    activityName: string
}

export interface Memory {
    key: string
    kind: string
    personIds: number[]
    photoIds: number[]
    text: string
    context: string
    category: string
    date: string
    recordTime: RecordTime
    createdAt: string
    milestoneId: number
    interviewId: number
    photoId: number
    eventId: number
}

export interface SameAgeOption {
    ageMonths: number
    peopleCount: number
}

export interface SameAgeRow {
    person: Person
    date: string
    height: GrowthData | null
    weight: GrowthData | null
    milestones: Milestone[]
    contextMilestones: Milestone[]
    interviews: Interview[]
    photoIds: number[]
    portraits: PortraitPhoto[]
}

export interface BookSources {
    people: Person[]
    milestones: Milestone[]
    photos: Image[]
    growthData: GrowthData[]
    photoPeople: Record<number, number[]>
    untagged: number[]
    interviews: BookInterview[]
}

export interface Book {
    id: number
    familyId: number
    personId: number
    personIds: number[]
    preset: string
    title: string
    startDate: string
    endDate: string
    coverPhotoId: number
    density: string
    categories: string[]
    match: string
    introduction: string
    letter: string
    signature: string
    showGrowth: boolean
    items: BookItem[]
    excluded: BookItem[]
    revision: number
    createdBy: number
    createdAt: string
    updatedAt: string
    reviewedAt: string
}

export interface BookContent {
    title: string
    coverPhotoId: number
    density: string
    categories: string[]
    match: string
    introduction: string
    letter: string
    signature: string
    showGrowth: boolean
    items: BookItem[]
    excluded: BookItem[]
    reviewedAt: string
}

export interface VideoClip {
    id: number
    familyId: number
    sourceImageId: number
    startMs: number
    endMs: number
    posterMs: number
    title: string
    createdBy: number
    createdAt: string
    updatedAt: string
    revision: number
    personIds: number[]
    posterFocus: Focus | null
    people: ClipPerson[]
    createdByName: string
    thumbUrl: string
    unplayable: boolean
}

export interface ClipPersonChoice {
    id: number
    name: string
    inCast: boolean
    extended: boolean
}

export interface Focus {
    x: number
    y: number
}

export interface EventHighlightSet {
    personId: number
    name: string
    revision: number
    clips: VideoClip[]
}

export interface ImportSection {
    section: string
    imported: number
    merged: number
    skipped: number
    peopleDropped: number
    clipsDropped: number
}

export interface ImportPerson {
    Id: number
    FamilyId: number
    Gender: number
    Name: string
    Birthday: string
    Age: string
    ImageId: number
    BirthTime: string
    BirthPlace: string
    ProfileCropX: number
    ProfileCropY: number
    ProfileCropScale: number
    IsPregnancy: boolean
    Extended: boolean
    StatedBirth: StatedDate | null
    Died: boolean
    StatedDeath: StatedDate | null
}

export interface PersonMatch {
    importPerson: ImportPerson
    existingPerson: Person | null
    matchType: string
    confidence: number
}

export interface AdminUserInfo {
    id: number
    name: string
    email: string
    creation: string
    lastLogin: string
    familyId: number
    familyName: string
    isAdmin: boolean
    familyVideoEnabled: boolean
    familyStorageQuotaGB: number
    familyStorageQuotaBytes: number
    familyStorageUsedBytes: number
}

export interface PhotoAttempt {
    time: string
    imageId: number
    reprocess: boolean
    success: boolean
    durationMs: number
    reason: string
}

export interface MissingOriginal {
    imageId: number
    familyId: number
    status: number
    filePath: string
    createdAt: string
}

export interface OrphanOriginal {
    name: string
    sizeBytes: number
    modTime: string
}

export interface LogFileInfo {
    name: string
    size: number
    modTime: string
    isToday: boolean
    sizeString: string
}

export interface PublicLogEntry {
    timestamp: string
    level: string
    category: string
    message: string
    data: any
    userId: number | null
    ip: string
    userAgent: string
    duration: number | null
    handlerDuration: number | null
    httpMethod: string
    httpPath: string
    httpStatus: number | null
    stackTrace: string
}

export interface LogStats {
    totalFiles: number
    totalSize: number
    byLevel: Record<string, number>
    byCategory: Record<string, number>
    recent: PublicLogEntry[]
    errors: PublicLogEntry[]
    performanceStats: PerformanceStats
}

export interface APNsConfigInfo {
    configured: boolean
    teamId: string
    keyId: string
    bundleId: string
    keyPath: string
    environment: string
    keyLoaded: boolean
    loadError: string
}

export interface PushWorkerStats {
    enabled: boolean
    isRunning: boolean
    queueLength: number
    sent: number
    failed: number
    deactivated: number
    suppressed: number
    lastSentAt: string
    lastError: string
    lastErrorAt: string
    recentAttempts: PushAttempt[]
}

export interface PushConfigIssue {
    setting: string
    detail: string
}

export interface AdminPushDevice {
    id: number
    userId: number
    userName: string
    userEmail: string
    tokenHint: string
    platform: string
    environment: string
    bundleId: string
    createdAt: string
    updatedAt: string
    isActive: boolean
    environmentMismatch: boolean
}

export interface SeedRunInfo {
    id: number
    createdAt: string
    createdBy: number
    domain: string
    emails: string[]
    accounts: number
    families: number
    existing: number
}

export interface SeedAccountInfo {
    email: string
    name: string
    family: string
    access: string
}

export interface ActivitySummary {
    date: string
    photos: number
    milestones: number
    logins: number
}

export interface SystemHealthSummary {
    photosProcessing: number
    photosFailed: number
}

export interface DataPoint {
    date: string
    value: number
}

export interface DistributionPoint {
    label: string
    value: number
}

export interface EngagementMetrics {
    total: number
    neverLoggedIn: number
    active7d: number
    active30d: number
    dormant90d: number
}

export interface FamilyActivity {
    familyName: string
    totalPhotos: number
    totalMilestones: number
    lastActive: string
    score: number
}

export interface FamilyContentStats {
    familyName: string
    photos: number
    milestones: number
    people: number
    photosPerPerson: number
    milestonesPerPerson: number
}

export interface StorageMetrics {
    totalSize: number
    averageFileSize: number
}

export interface ProcessingMetrics {
    successRate: number
    queueLength: number
}

export interface PhotoFailureReport {
    failed: number
    stuck: number
    recentFailures: FailedPhoto[]
}

export interface ConfigProblem {
    setting: string
    detail: string
}

export interface LogProblems {
    latestFailureAt: string
    reviewedThrough: string
    windowHours: number
    errors: number
    recentErrors: PublicLogEntry[]
    requests4xx: number
    requests5xx: number
    unavailable: boolean
}

export interface PhotoProblems {
    failed: number
    stuck: number
    analysisFailed: number
    workerStopped: boolean
    queueLength: number
}

export interface VideoProblems {
    enabled: boolean
    available: boolean
    reason: string
    queueLength: number
    failed: number
    rejected: number
    stuck: number
    failedDeletes: number
}

export interface PushProblems {
    failed: number
    lastError: string
    lastErrorAt: string
}

export interface MailProblems {
    failed: number
    lastError: string
    lastErrorAt: string
    queueLength: number
}

export interface HostProblems {
    available: boolean
    diskUsedPct: number
    diskLow: boolean
    proxy5xx: number
    proxy4xx: number
    windowSeconds: number
}

export interface BackupProblems {
    available: boolean
    registered: boolean
    neverRun: boolean
    stale: boolean
    lastSuccess: string
    sizeKb: number
}

export interface DigestPerson {
    name: string
    signedIn: boolean
    lastLogin: string
    joined: boolean
    photos: number
    messages: number
}

export interface HostSystem {
    load_avg: HostLoadAvg
    memory: HostMemory
    cpu: HostCPU
    disk: HostDisk
}

export interface HostApp {
    name: string
    disk_kb: number
    traffic: HostTraffic
    backups: HostBackups
    releases: HostRelease[]
}

export interface MailAttempt {
    time: string
    kind: string
    to: string
    success: boolean
    attempts: number
    permanent: boolean
    error: string
}

export interface AdminMobileVersionPlatform {
    platform: string
    configured: boolean
    minimumVersion: string
    latestVersion: string
    updateUrl: string
    updateMessage: string
    allowedHosts: string[]
    warnings: string[]
}

export interface ImportRow {
    raw: string
    answer: string
    ref: string
    confidence: string
}

export interface ImportAnswer {
    ref: string
    answer: string
    newText: string
    keep: boolean
}

export interface Entry {
    id: number
    seasonId: number
    familyId: number
    name: string
    format: string
    style: string
    division: string
    level: string
    notes: string
    createdAt: string
}

export interface Appearance {
    id: number
    eventId: number
    entryId: number
    familyId: number
    occurredAt: string
    notes: string
    createdAt: string
    round: string
    opponent: string
    outcome: string
    scoreFor: number | null
    scoreAgainst: number | null
    revision: number
}

export interface Result {
    id: number
    appearanceId: number
    familyId: number
    kind: string
    label: string
    rank: number | null
    outOf: number | null
    category: string
    score: number | null
    personId: number | null
    notes: string
    sortOrder: number
    createdAt: string
}

export interface EventSummary {
    noncompetitive: boolean
    id: number
    name: string
    host: string
    location: string
    startDate: string
    endDate: string
}

export interface HomeEvent {
    event: Event
    appearances: number
}

export interface RecapRoutineInput {
    entryId: number
    performances: RecapPerformanceInput[]
}

export interface PublishedRoutine {
    cast: PublishedCastMember[]
    name: string
    format: string
    style: string
    division: string
    level: string
    dancers: string[]
    performances: PublishedPerformance[]
}

export interface RecapMedia {
    downloadUrl: string
    kind: string
    url: string
    index: number
    status: string
    width: number
    height: number
    focus: Focus | null
}

export interface RecapHighlight {
    downloadUrl: string
    index: number
    url: string
    title: string
    status: string
    names: string[]
    durationMs: number
    width: number
    height: number
    focus: Focus | null
}

export interface RecapPersonHighlights {
    name: string
    highlights: RecapHighlight[]
}

export interface RecapPerson {
    name: string
    portrait: string
    cropX: number
    cropY: number
    cropScale: number
}

export interface FamilyPageMemberSettings {
    personId: number
    name: string
    line: string
    showAge: boolean
    showPhoto: boolean
}

export interface PublicFamilyPageMember {
    name: string
    line: string
    ageYears: number | null
    photoUrl: string
    cropX: number
    cropY: number
    cropScale: number
}

export interface MediaMatch {
    source: string
    offsetMs: number
    snippet: string
}

export interface FaceBox {
    left: number
    top: number
    right: number
    bottom: number
}

export interface TagSuggestion {
    id: number
    photoId: number
    familyId: number
    tagId: number
    label: string
    score: number
    status: number
    createdAt: string
    frameMs: number
}

export interface BookInterview {
    interview: Interview
    questions: InterviewQuestion[]
    answers: Milestone[]
    changes: BookInterviewChange[]
}

export interface BookItem {
    kind: BookItemKind
    sourceId: number
    photoId: number
    caption: string
    pinned: boolean
}

export interface ClipPerson {
    id: number
    name: string
}

export interface PerformanceStats {
    totalRequests: number
    averageResponse: number
    medianResponse: number
    p90Response: number
    p95Response: number
    p99Response: number
    slowestEndpoints: EndpointStats[]
    endpointStats: Record<string, EndpointStats>
    requestLatency: RequestLatencyStats
}

export interface PushAttempt {
    time: string
    userId: number
    tokenId: number
    tokenHint: string
    kind: string
    success: boolean
    statusCode: number
    reason: string
    apnsId: string
}

export interface FailedPhoto {
    id: number
    filePath: string
    createdAt: string
}

export interface HostLoadAvg {
    one: number
    five: number
    fifteen: number
}

export interface HostMemory {
    total_kb: number
    available_kb: number
    used_kb: number
    used_pct: number
}

export interface HostCPU {
    user_pct: number
    system_pct: number
    idle_pct: number
    iowait_pct: number
}

export interface HostDisk {
    total_kb: number
    used_kb: number
    free_kb: number
    used_pct: number
}

export interface HostTraffic {
    window_seconds: number
    requests_total: number
    requests_per_min: number
    error_4xx: number
    error_5xx: number
    error_pct: number
}

export interface HostBackups {
    registered: boolean
    last_success: string
    age_seconds: number
    size_kb: number
}

export interface HostRelease {
    name: string
    sha: string
    deployed_at: string
    current: boolean
}

export interface RecapPerformanceInput {
    appearanceId: number
    revision: number
    mediaIds: number[]
}

export interface PublishedCastMember {
    name: string
    role: string
}

export interface PublishedPerformance {
    day: string
    round: string
    opponent: string
    outcome: string
    scoreFor: number | null
    scoreAgainst: number | null
    results: PublishedResult[]
    media: RecapMedia[]
}

export interface BookInterviewChange {
    questionId: number
    before: string
    after: string
}

export interface EndpointStats {
    path: string
    method: string
    count: number
    averageResponse: number
    minResponse: number
    maxResponse: number
    errorRate: number
}

export interface RequestLatencyStats {
    app: ResponseTimingStats
    uploads: ResponseTimingStats
    downloads: ResponseTimingStats
    cacheChecks: ResponseTimingStats
    slowestAppEndpoints: EndpointStats[]
}

export interface PublishedResult {
    kind: string
    label: string
    rank: number | null
    outOf: number | null
    category: string
    score: number | null
    dancerName: string
    individual: boolean
}

export interface ResponseTimingStats {
    count: number
    medianResponse: number
    p95Response: number
}

export async function CreateAccount(data: CreateAccountRequest): Promise<rpc.Response<CreateAccountResponse>> {
    return await rpc.call<CreateAccountResponse>('CreateAccount', JSON.stringify(data));
}

export async function GetAuthContext(data: Empty): Promise<rpc.Response<AuthResponse>> {
    return await rpc.call<AuthResponse>('GetAuthContext', JSON.stringify(data));
}

export async function GetFamilyInfo(data: Empty): Promise<rpc.Response<FamilyInfoResponse>> {
    return await rpc.call<FamilyInfoResponse>('GetFamilyInfo', JSON.stringify(data));
}

export async function JoinFamily(data: JoinFamilyRequest): Promise<rpc.Response<JoinFamilyResponse>> {
    return await rpc.call<JoinFamilyResponse>('JoinFamily', JSON.stringify(data));
}

export async function GetInviteClaims(data: GetInviteClaimsRequest): Promise<rpc.Response<GetInviteClaimsResponse>> {
    return await rpc.call<GetInviteClaimsResponse>('GetInviteClaims', JSON.stringify(data));
}

export async function ListFamilyMembers(data: ListFamilyMembersRequest): Promise<rpc.Response<ListFamilyMembersResponse>> {
    return await rpc.call<ListFamilyMembersResponse>('ListFamilyMembers', JSON.stringify(data));
}

export async function LeaveFamily(data: FamilyIdRequest): Promise<rpc.Response<LeaveFamilyResponse>> {
    return await rpc.call<LeaveFamilyResponse>('LeaveFamily', JSON.stringify(data));
}

export async function RemoveFamilyMember(data: RemoveFamilyMemberRequest): Promise<rpc.Response<RemoveFamilyMemberResponse>> {
    return await rpc.call<RemoveFamilyMemberResponse>('RemoveFamilyMember', JSON.stringify(data));
}

export async function RotateInviteCode(data: FamilyIdRequest): Promise<rpc.Response<RotateInviteCodeResponse>> {
    return await rpc.call<RotateInviteCodeResponse>('RotateInviteCode', JSON.stringify(data));
}

export async function RequestPasswordReset(data: RequestPasswordResetRequest): Promise<rpc.Response<RequestPasswordResetResponse>> {
    return await rpc.call<RequestPasswordResetResponse>('RequestPasswordReset', JSON.stringify(data));
}

export async function ValidatePasswordResetToken(data: ValidatePasswordResetTokenRequest): Promise<rpc.Response<ValidatePasswordResetTokenResponse>> {
    return await rpc.call<ValidatePasswordResetTokenResponse>('ValidatePasswordResetToken', JSON.stringify(data));
}

export async function ResetPassword(data: ResetPasswordRequest): Promise<rpc.Response<ResetPasswordResponse>> {
    return await rpc.call<ResetPasswordResponse>('ResetPassword', JSON.stringify(data));
}

export async function ListFamilyLinks(data: ListFamilyLinksRequest): Promise<rpc.Response<ListFamilyLinksResponse>> {
    return await rpc.call<ListFamilyLinksResponse>('ListFamilyLinks', JSON.stringify(data));
}

export async function CreateFamilyLink(data: CreateFamilyLinkRequest): Promise<rpc.Response<CreateFamilyLinkResponse>> {
    return await rpc.call<CreateFamilyLinkResponse>('CreateFamilyLink', JSON.stringify(data));
}

export async function AcceptFamilyLink(data: AcceptFamilyLinkRequest): Promise<rpc.Response<FamilyLinkActionResponse>> {
    return await rpc.call<FamilyLinkActionResponse>('AcceptFamilyLink', JSON.stringify(data));
}

export async function UpdateFamilyLink(data: UpdateFamilyLinkRequest): Promise<rpc.Response<FamilyLinkActionResponse>> {
    return await rpc.call<FamilyLinkActionResponse>('UpdateFamilyLink', JSON.stringify(data));
}

export async function RevokeFamilyLink(data: FamilyLinkIdRequest): Promise<rpc.Response<FamilyLinkActionResponse>> {
    return await rpc.call<FamilyLinkActionResponse>('RevokeFamilyLink', JSON.stringify(data));
}

export async function GetPersonSharing(data: GetPersonSharingRequest): Promise<rpc.Response<GetPersonSharingResponse>> {
    return await rpc.call<GetPersonSharingResponse>('GetPersonSharing', JSON.stringify(data));
}

export async function SharePersonWithFamily(data: SharePersonRequest): Promise<rpc.Response<PersonSharingActionResponse>> {
    return await rpc.call<PersonSharingActionResponse>('SharePersonWithFamily', JSON.stringify(data));
}

export async function UnsharePersonFromFamily(data: UnsharePersonRequest): Promise<rpc.Response<PersonSharingActionResponse>> {
    return await rpc.call<PersonSharingActionResponse>('UnsharePersonFromFamily', JSON.stringify(data));
}

export async function AddPerson(data: AddPersonRequest): Promise<rpc.Response<GetPersonResponse>> {
    return await rpc.call<GetPersonResponse>('AddPerson', JSON.stringify(data));
}

export async function ListPeople(data: Empty): Promise<rpc.Response<ListPeopleResponse>> {
    return await rpc.call<ListPeopleResponse>('ListPeople', JSON.stringify(data));
}

export async function GetPerson(data: GetPersonRequest): Promise<rpc.Response<GetPersonResponse>> {
    return await rpc.call<GetPersonResponse>('GetPerson', JSON.stringify(data));
}

export async function UpdatePerson(data: UpdatePersonRequest): Promise<rpc.Response<GetPersonResponse>> {
    return await rpc.call<GetPersonResponse>('UpdatePerson', JSON.stringify(data));
}

export async function SetProfilePhoto(data: SetProfilePhotoRequest): Promise<rpc.Response<SetProfilePhotoResponse>> {
    return await rpc.call<SetProfilePhotoResponse>('SetProfilePhoto', JSON.stringify(data));
}

export async function MergePeople(data: MergePeopleRequest): Promise<rpc.Response<MergePeopleResponse>> {
    return await rpc.call<MergePeopleResponse>('MergePeople', JSON.stringify(data));
}

export async function GetPersonDeletionSummary(data: PersonDeletionRequest): Promise<rpc.Response<PersonDeletionSummary>> {
    return await rpc.call<PersonDeletionSummary>('GetPersonDeletionSummary', JSON.stringify(data));
}

export async function DeletePerson(data: PersonDeletionRequest): Promise<rpc.Response<DeletePersonResponse>> {
    return await rpc.call<DeletePersonResponse>('DeletePerson', JSON.stringify(data));
}

export async function GetFamilyTimeline(data: GetFamilyTimelineRequest): Promise<rpc.Response<GetFamilyTimelineResponse>> {
    return await rpc.call<GetFamilyTimelineResponse>('GetFamilyTimeline', JSON.stringify(data));
}

export async function ListHouseholdPeople(data: Empty): Promise<rpc.Response<ListHouseholdPeopleResponse>> {
    return await rpc.call<ListHouseholdPeopleResponse>('ListHouseholdPeople', JSON.stringify(data));
}

export async function SetPeopleExtended(data: SetPeopleExtendedRequest): Promise<rpc.Response<SetPeopleExtendedResponse>> {
    return await rpc.call<SetPeopleExtendedResponse>('SetPeopleExtended', JSON.stringify(data));
}

export async function GetPersonRelations(data: GetPersonRelationsRequest): Promise<rpc.Response<GetPersonRelationsResponse>> {
    return await rpc.call<GetPersonRelationsResponse>('GetPersonRelations', JSON.stringify(data));
}

export async function GetRelationLabels(data: GetRelationLabelsRequest): Promise<rpc.Response<GetRelationLabelsResponse>> {
    return await rpc.call<GetRelationLabelsResponse>('GetRelationLabels', JSON.stringify(data));
}

export async function AddRelation(data: AddRelationRequest): Promise<rpc.Response<RelationActionResponse>> {
    return await rpc.call<RelationActionResponse>('AddRelation', JSON.stringify(data));
}

export async function RemoveRelation(data: RemoveRelationRequest): Promise<rpc.Response<RelationActionResponse>> {
    return await rpc.call<RelationActionResponse>('RemoveRelation', JSON.stringify(data));
}

export async function AddGrowthData(data: AddGrowthDataRequest): Promise<rpc.Response<AddGrowthDataResponse>> {
    return await rpc.call<AddGrowthDataResponse>('AddGrowthData', JSON.stringify(data));
}

export async function AddCheckup(data: AddCheckupRequest): Promise<rpc.Response<AddCheckupResponse>> {
    return await rpc.call<AddCheckupResponse>('AddCheckup', JSON.stringify(data));
}

export async function GetGrowthData(data: GetGrowthDataRequest): Promise<rpc.Response<GetGrowthDataResponse>> {
    return await rpc.call<GetGrowthDataResponse>('GetGrowthData', JSON.stringify(data));
}

export async function UpdateGrowthData(data: UpdateGrowthDataRequest): Promise<rpc.Response<UpdateGrowthDataResponse>> {
    return await rpc.call<UpdateGrowthDataResponse>('UpdateGrowthData', JSON.stringify(data));
}

export async function DeleteGrowthData(data: DeleteGrowthDataRequest): Promise<rpc.Response<DeleteGrowthDataResponse>> {
    return await rpc.call<DeleteGrowthDataResponse>('DeleteGrowthData', JSON.stringify(data));
}

export async function AddMilestone(data: AddMilestoneRequest): Promise<rpc.Response<AddMilestoneResponse>> {
    return await rpc.call<AddMilestoneResponse>('AddMilestone', JSON.stringify(data));
}

export async function GetPersonMilestones(data: GetPersonMilestonesRequest): Promise<rpc.Response<GetPersonMilestonesResponse>> {
    return await rpc.call<GetPersonMilestonesResponse>('GetPersonMilestones', JSON.stringify(data));
}

export async function GetMilestone(data: GetMilestoneRequest): Promise<rpc.Response<GetMilestoneResponse>> {
    return await rpc.call<GetMilestoneResponse>('GetMilestone', JSON.stringify(data));
}

export async function UpdateMilestone(data: UpdateMilestoneRequest): Promise<rpc.Response<UpdateMilestoneResponse>> {
    return await rpc.call<UpdateMilestoneResponse>('UpdateMilestone', JSON.stringify(data));
}

export async function DeleteMilestone(data: DeleteMilestoneRequest): Promise<rpc.Response<DeleteMilestoneResponse>> {
    return await rpc.call<DeleteMilestoneResponse>('DeleteMilestone', JSON.stringify(data));
}

export async function SearchMilestones(data: SearchMilestonesRequest): Promise<rpc.Response<SearchMilestonesResponse>> {
    return await rpc.call<SearchMilestonesResponse>('SearchMilestones', JSON.stringify(data));
}

export async function UpdateMilestoneTags(data: UpdateMilestoneTagsRequest): Promise<rpc.Response<UpdateMilestoneTagsResponse>> {
    return await rpc.call<UpdateMilestoneTagsResponse>('UpdateMilestoneTags', JSON.stringify(data));
}

export async function GetInterviewQuestions(data: GetInterviewQuestionsRequest): Promise<rpc.Response<InterviewQuestionsResponse>> {
    return await rpc.call<InterviewQuestionsResponse>('GetInterviewQuestions', JSON.stringify(data));
}

export async function SaveInterviewQuestions(data: SaveInterviewQuestionsRequest): Promise<rpc.Response<InterviewQuestionsResponse>> {
    return await rpc.call<InterviewQuestionsResponse>('SaveInterviewQuestions', JSON.stringify(data));
}

export async function MergeInterviewQuestions(data: MergeInterviewQuestionsRequest): Promise<rpc.Response<InterviewQuestionsResponse>> {
    return await rpc.call<InterviewQuestionsResponse>('MergeInterviewQuestions', JSON.stringify(data));
}

export async function SetInterviewCadence(data: SetInterviewCadenceRequest): Promise<rpc.Response<SetInterviewCadenceResponse>> {
    return await rpc.call<SetInterviewCadenceResponse>('SetInterviewCadence', JSON.stringify(data));
}

export async function GetInterviewSetup(data: GetInterviewSetupRequest): Promise<rpc.Response<GetInterviewSetupResponse>> {
    return await rpc.call<GetInterviewSetupResponse>('GetInterviewSetup', JSON.stringify(data));
}

export async function StartInterview(data: StartInterviewRequest): Promise<rpc.Response<InterviewResponse>> {
    return await rpc.call<InterviewResponse>('StartInterview', JSON.stringify(data));
}

export async function GetInterview(data: GetInterviewRequest): Promise<rpc.Response<GetInterviewResponse>> {
    return await rpc.call<GetInterviewResponse>('GetInterview', JSON.stringify(data));
}

export async function SaveInterviewAnswer(data: SaveInterviewAnswerRequest): Promise<rpc.Response<SaveInterviewAnswerResponse>> {
    return await rpc.call<SaveInterviewAnswerResponse>('SaveInterviewAnswer', JSON.stringify(data));
}

export async function SetInterviewAnswerNote(data: SetInterviewAnswerNoteRequest): Promise<rpc.Response<SetInterviewAnswerNoteResponse>> {
    return await rpc.call<SetInterviewAnswerNoteResponse>('SetInterviewAnswerNote', JSON.stringify(data));
}

export async function AddInterviewQuestion(data: AddInterviewQuestionRequest): Promise<rpc.Response<AddInterviewQuestionResponse>> {
    return await rpc.call<AddInterviewQuestionResponse>('AddInterviewQuestion', JSON.stringify(data));
}

export async function UpdateInterview(data: UpdateInterviewRequest): Promise<rpc.Response<InterviewResponse>> {
    return await rpc.call<InterviewResponse>('UpdateInterview', JSON.stringify(data));
}

export async function DeleteInterview(data: DeleteInterviewRequest): Promise<rpc.Response<DeleteInterviewResponse>> {
    return await rpc.call<DeleteInterviewResponse>('DeleteInterview', JSON.stringify(data));
}

export async function GetPersonInterviews(data: GetPersonInterviewsRequest): Promise<rpc.Response<GetPersonInterviewsResponse>> {
    return await rpc.call<GetPersonInterviewsResponse>('GetPersonInterviews', JSON.stringify(data));
}

export async function GetFamilyInterviews(data: GetFamilyInterviewsRequest): Promise<rpc.Response<GetFamilyInterviewsResponse>> {
    return await rpc.call<GetFamilyInterviewsResponse>('GetFamilyInterviews', JSON.stringify(data));
}

export async function CompareInterviewAnswers(data: CompareInterviewAnswersRequest): Promise<rpc.Response<CompareInterviewAnswersResponse>> {
    return await rpc.call<CompareInterviewAnswersResponse>('CompareInterviewAnswers', JSON.stringify(data));
}

export async function PreviewInterviewImport(data: PreviewInterviewImportRequest): Promise<rpc.Response<PreviewInterviewImportResponse>> {
    return await rpc.call<PreviewInterviewImportResponse>('PreviewInterviewImport', JSON.stringify(data));
}

export async function ImportInterviews(data: ImportInterviewsRequest): Promise<rpc.Response<ImportInterviewsResponse>> {
    return await rpc.call<ImportInterviewsResponse>('ImportInterviews', JSON.stringify(data));
}

export async function SaveHistoricalInterview(data: SaveHistoricalInterviewRequest): Promise<rpc.Response<InterviewResponse>> {
    return await rpc.call<InterviewResponse>('SaveHistoricalInterview', JSON.stringify(data));
}

export async function ListActivities(data: ListActivitiesRequest): Promise<rpc.Response<ListActivitiesResponse>> {
    return await rpc.call<ListActivitiesResponse>('ListActivities', JSON.stringify(data));
}

export async function CreateActivity(data: CreateActivityRequest): Promise<rpc.Response<ActivityResponse>> {
    return await rpc.call<ActivityResponse>('CreateActivity', JSON.stringify(data));
}

export async function UpdateActivity(data: UpdateActivityRequest): Promise<rpc.Response<ActivityResponse>> {
    return await rpc.call<ActivityResponse>('UpdateActivity', JSON.stringify(data));
}

export async function DeleteActivity(data: ActivityIdRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('DeleteActivity', JSON.stringify(data));
}

export async function ListSeasons(data: ListSeasonsRequest): Promise<rpc.Response<ListSeasonsResponse>> {
    return await rpc.call<ListSeasonsResponse>('ListSeasons', JSON.stringify(data));
}

export async function CreateSeason(data: CreateSeasonRequest): Promise<rpc.Response<SeasonResponse>> {
    return await rpc.call<SeasonResponse>('CreateSeason', JSON.stringify(data));
}

export async function UpdateSeason(data: UpdateSeasonRequest): Promise<rpc.Response<SeasonResponse>> {
    return await rpc.call<SeasonResponse>('UpdateSeason', JSON.stringify(data));
}

export async function DeleteSeason(data: SeasonIdRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('DeleteSeason', JSON.stringify(data));
}

export async function CreateEvent(data: CreateEventRequest): Promise<rpc.Response<EventResponse>> {
    return await rpc.call<EventResponse>('CreateEvent', JSON.stringify(data));
}

export async function UpdateEvent(data: UpdateEventRequest): Promise<rpc.Response<EventResponse>> {
    return await rpc.call<EventResponse>('UpdateEvent', JSON.stringify(data));
}

export async function DeleteEvent(data: EventIdRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('DeleteEvent', JSON.stringify(data));
}

export async function CreateEntry(data: CreateEntryRequest): Promise<rpc.Response<EntryResponse>> {
    return await rpc.call<EntryResponse>('CreateEntry', JSON.stringify(data));
}

export async function UpdateEntry(data: UpdateEntryRequest): Promise<rpc.Response<EntryResponse>> {
    return await rpc.call<EntryResponse>('UpdateEntry', JSON.stringify(data));
}

export async function DeleteEntry(data: EntryIdRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('DeleteEntry', JSON.stringify(data));
}

export async function SetEntryRoster(data: SetEntryRosterRequest): Promise<rpc.Response<EntryResponse>> {
    return await rpc.call<EntryResponse>('SetEntryRoster', JSON.stringify(data));
}

export async function CreateAppearance(data: CreateAppearanceRequest): Promise<rpc.Response<AppearanceResponse>> {
    return await rpc.call<AppearanceResponse>('CreateAppearance', JSON.stringify(data));
}

export async function UpdateAppearance(data: UpdateAppearanceRequest): Promise<rpc.Response<AppearanceResponse>> {
    return await rpc.call<AppearanceResponse>('UpdateAppearance', JSON.stringify(data));
}

export async function DeleteAppearance(data: AppearanceIdRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('DeleteAppearance', JSON.stringify(data));
}

export async function SetAppearanceResults(data: SetAppearanceResultsRequest): Promise<rpc.Response<AppearanceResponse>> {
    return await rpc.call<AppearanceResponse>('SetAppearanceResults', JSON.stringify(data));
}

export async function SaveAppearance(data: SaveAppearanceRequest): Promise<rpc.Response<AppearanceResponse>> {
    return await rpc.call<AppearanceResponse>('SaveAppearance', JSON.stringify(data));
}

export async function GetActivitySyncSupport(data: GetActivitySyncSupportRequest): Promise<rpc.Response<GetActivitySyncSupportResponse>> {
    return await rpc.call<GetActivitySyncSupportResponse>('GetActivitySyncSupport', JSON.stringify(data));
}

export async function SyncSaveAppearance(data: SyncSaveAppearanceRequest): Promise<rpc.Response<AppearanceMutationResponse>> {
    return await rpc.call<AppearanceMutationResponse>('SyncSaveAppearance', JSON.stringify(data));
}

export async function SyncDeleteAppearance(data: SyncDeleteAppearanceRequest): Promise<rpc.Response<AppearanceMutationResponse>> {
    return await rpc.call<AppearanceMutationResponse>('SyncDeleteAppearance', JSON.stringify(data));
}

export async function GetSeasonOverview(data: GetSeasonOverviewRequest): Promise<rpc.Response<GetSeasonOverviewResponse>> {
    return await rpc.call<GetSeasonOverviewResponse>('GetSeasonOverview', JSON.stringify(data));
}

export async function GetEventDetail(data: GetEventDetailRequest): Promise<rpc.Response<GetEventDetailResponse>> {
    return await rpc.call<GetEventDetailResponse>('GetEventDetail', JSON.stringify(data));
}

export async function GetEntryHistory(data: GetEntryHistoryRequest): Promise<rpc.Response<GetEntryHistoryResponse>> {
    return await rpc.call<GetEntryHistoryResponse>('GetEntryHistory', JSON.stringify(data));
}

export async function GetPersonSeason(data: GetPersonSeasonRequest): Promise<rpc.Response<GetPersonSeasonResponse>> {
    return await rpc.call<GetPersonSeasonResponse>('GetPersonSeason', JSON.stringify(data));
}

export async function ListActivityVocabulary(data: ListActivityVocabularyRequest): Promise<rpc.Response<ListActivityVocabularyResponse>> {
    return await rpc.call<ListActivityVocabularyResponse>('ListActivityVocabulary', JSON.stringify(data));
}

export async function GetActivitiesHome(data: GetActivitiesHomeRequest): Promise<rpc.Response<GetActivitiesHomeResponse>> {
    return await rpc.call<GetActivitiesHomeResponse>('GetActivitiesHome', JSON.stringify(data));
}

export async function SetAppearancePhotos(data: SetAppearancePhotosRequest): Promise<rpc.Response<AppearanceResponse>> {
    return await rpc.call<AppearanceResponse>('SetAppearancePhotos', JSON.stringify(data));
}

export async function SetEventPhotos(data: SetEventPhotosRequest): Promise<rpc.Response<SetEventPhotosResponse>> {
    return await rpc.call<SetEventPhotosResponse>('SetEventPhotos', JSON.stringify(data));
}

export async function CreateRecapLink(data: CreateRecapLinkRequest): Promise<rpc.Response<CreateRecapLinkResponse>> {
    return await rpc.call<CreateRecapLinkResponse>('CreateRecapLink', JSON.stringify(data));
}

export async function ListRecapLinks(data: ListRecapLinksRequest): Promise<rpc.Response<ListRecapLinksResponse>> {
    return await rpc.call<ListRecapLinksResponse>('ListRecapLinks', JSON.stringify(data));
}

export async function RevokeRecapLink(data: RevokeRecapLinkRequest): Promise<rpc.Response<DeleteResponse>> {
    return await rpc.call<DeleteResponse>('RevokeRecapLink', JSON.stringify(data));
}

export async function GetRecap(data: GetRecapRequest): Promise<rpc.Response<GetRecapResponse>> {
    return await rpc.call<GetRecapResponse>('GetRecap', JSON.stringify(data));
}

export async function GetRecapVideoPlayback(data: GetRecapVideoPlaybackRequest): Promise<rpc.Response<GetRecapVideoPlaybackResponse>> {
    return await rpc.call<GetRecapVideoPlaybackResponse>('GetRecapVideoPlayback', JSON.stringify(data));
}

export async function GetRecapHighlightPlayback(data: GetRecapHighlightPlaybackRequest): Promise<rpc.Response<GetRecapVideoPlaybackResponse>> {
    return await rpc.call<GetRecapVideoPlaybackResponse>('GetRecapHighlightPlayback', JSON.stringify(data));
}

export async function PreviewRecapLink(data: PreviewRecapLinkRequest): Promise<rpc.Response<PreviewRecapLinkResponse>> {
    return await rpc.call<PreviewRecapLinkResponse>('PreviewRecapLink', JSON.stringify(data));
}

export async function GetFamilyPageSettings(data: GetFamilyPageSettingsRequest): Promise<rpc.Response<FamilyPageSettingsResponse>> {
    return await rpc.call<FamilyPageSettingsResponse>('GetFamilyPageSettings', JSON.stringify(data));
}

export async function PublishFamilyPage(data: PublishFamilyPageRequest): Promise<rpc.Response<FamilyPageSettingsResponse>> {
    return await rpc.call<FamilyPageSettingsResponse>('PublishFamilyPage', JSON.stringify(data));
}

export async function UnpublishFamilyPage(data: UnpublishFamilyPageRequest): Promise<rpc.Response<FamilyPageSettingsResponse>> {
    return await rpc.call<FamilyPageSettingsResponse>('UnpublishFamilyPage', JSON.stringify(data));
}

export async function GetPublicFamilyPage(data: GetPublicFamilyPageRequest): Promise<rpc.Response<GetPublicFamilyPageResponse>> {
    return await rpc.call<GetPublicFamilyPageResponse>('GetPublicFamilyPage', JSON.stringify(data));
}

export async function CreateTag(data: CreateTagRequest): Promise<rpc.Response<CreateTagResponse>> {
    return await rpc.call<CreateTagResponse>('CreateTag', JSON.stringify(data));
}

export async function UpdateTag(data: UpdateTagRequest): Promise<rpc.Response<UpdateTagResponse>> {
    return await rpc.call<UpdateTagResponse>('UpdateTag', JSON.stringify(data));
}

export async function DeleteTag(data: DeleteTagRequest): Promise<rpc.Response<DeleteTagResponse>> {
    return await rpc.call<DeleteTagResponse>('DeleteTag', JSON.stringify(data));
}

export async function ListTags(data: ListTagsRequest): Promise<rpc.Response<ListTagsResponse>> {
    return await rpc.call<ListTagsResponse>('ListTags', JSON.stringify(data));
}

export async function SendMessage(data: SendMessageRequest): Promise<rpc.Response<SendMessageResponse>> {
    return await rpc.call<SendMessageResponse>('SendMessage', JSON.stringify(data));
}

export async function GetChatMessages(data: GetChatMessagesRequest): Promise<rpc.Response<GetChatMessagesResponse>> {
    return await rpc.call<GetChatMessagesResponse>('GetChatMessages', JSON.stringify(data));
}

export async function DeleteMessage(data: DeleteMessageRequest): Promise<rpc.Response<DeleteMessageResponse>> {
    return await rpc.call<DeleteMessageResponse>('DeleteMessage', JSON.stringify(data));
}

export async function GetPhoto(data: GetPhotoRequest): Promise<rpc.Response<GetPhotoResponse>> {
    return await rpc.call<GetPhotoResponse>('GetPhoto', JSON.stringify(data));
}

export async function UpdatePhoto(data: UpdatePhotoRequest): Promise<rpc.Response<UpdatePhotoResponse>> {
    return await rpc.call<UpdatePhotoResponse>('UpdatePhoto', JSON.stringify(data));
}

export async function DeletePhoto(data: DeletePhotoRequest): Promise<rpc.Response<DeletePhotoResponse>> {
    return await rpc.call<DeletePhotoResponse>('DeletePhoto', JSON.stringify(data));
}

export async function GetPhotoStatus(data: GetPhotoStatusRequest): Promise<rpc.Response<GetPhotoStatusResponse>> {
    return await rpc.call<GetPhotoStatusResponse>('GetPhotoStatus', JSON.stringify(data));
}

export async function ListFamilyPhotos(data: ListFamilyPhotosRequest): Promise<rpc.Response<ListFamilyPhotosResponse>> {
    return await rpc.call<ListFamilyPhotosResponse>('ListFamilyPhotos', JSON.stringify(data));
}

export async function AddPeopleToPhoto(data: AddPeopleToPhotoRequest): Promise<rpc.Response<AddPeopleToPhotoResponse>> {
    return await rpc.call<AddPeopleToPhotoResponse>('AddPeopleToPhoto', JSON.stringify(data));
}

export async function RemovePersonFromPhotoProc(data: RemovePersonFromPhotoRequest): Promise<rpc.Response<RemovePersonFromPhotoResponse>> {
    return await rpc.call<RemovePersonFromPhotoResponse>('RemovePersonFromPhotoProc', JSON.stringify(data));
}

export async function UpdatePhotoTags(data: UpdatePhotoTagsRequest): Promise<rpc.Response<UpdatePhotoTagsResponse>> {
    return await rpc.call<UpdatePhotoTagsResponse>('UpdatePhotoTags', JSON.stringify(data));
}

export async function GetVideoSupport(data: GetVideoSupportRequest): Promise<rpc.Response<GetVideoSupportResponse>> {
    return await rpc.call<GetVideoSupportResponse>('GetVideoSupport', JSON.stringify(data));
}

export async function BeginVideoUpload(data: BeginVideoUploadRequest): Promise<rpc.Response<BeginVideoUploadResponse>> {
    return await rpc.call<BeginVideoUploadResponse>('BeginVideoUpload', JSON.stringify(data));
}

export async function ResumeVideoUpload(data: CompleteVideoUploadRequest): Promise<rpc.Response<ResumeVideoUploadResponse>> {
    return await rpc.call<ResumeVideoUploadResponse>('ResumeVideoUpload', JSON.stringify(data));
}

export async function CompleteVideoUpload(data: CompleteVideoUploadRequest): Promise<rpc.Response<CompleteVideoUploadResponse>> {
    return await rpc.call<CompleteVideoUploadResponse>('CompleteVideoUpload', JSON.stringify(data));
}

export async function CancelVideoUpload(data: CancelVideoUploadRequest): Promise<rpc.Response<Empty>> {
    return await rpc.call<Empty>('CancelVideoUpload', JSON.stringify(data));
}

export async function SetFamilyVideoEnabled(data: SetFamilyVideoEnabledRequest): Promise<rpc.Response<Empty>> {
    return await rpc.call<Empty>('SetFamilyVideoEnabled', JSON.stringify(data));
}

export async function GetVideoPlayback(data: GetVideoPlaybackRequest): Promise<rpc.Response<GetVideoPlaybackResponse>> {
    return await rpc.call<GetVideoPlaybackResponse>('GetVideoPlayback', JSON.stringify(data));
}

export async function GetVideoProcessingStats(data: Empty): Promise<rpc.Response<VideoProcessingStats>> {
    return await rpc.call<VideoProcessingStats>('GetVideoProcessingStats', JSON.stringify(data));
}

export async function RetryFailedVideos(data: Empty): Promise<rpc.Response<RetryFailedVideosResponse>> {
    return await rpc.call<RetryFailedVideosResponse>('RetryFailedVideos', JSON.stringify(data));
}

export async function GetVideoTranscript(data: GetVideoTranscriptRequest): Promise<rpc.Response<GetVideoTranscriptResponse>> {
    return await rpc.call<GetVideoTranscriptResponse>('GetVideoTranscript', JSON.stringify(data));
}

export async function GetVideoMetadataSuggestions(data: GetVideoTranscriptRequest): Promise<rpc.Response<VideoMetadataSuggestions>> {
    return await rpc.call<VideoMetadataSuggestions>('GetVideoMetadataSuggestions', JSON.stringify(data));
}

export async function UpdateVideoTranscript(data: UpdateVideoTranscriptRequest): Promise<rpc.Response<GetVideoTranscriptResponse>> {
    return await rpc.call<GetVideoTranscriptResponse>('UpdateVideoTranscript', JSON.stringify(data));
}

export async function RemoveVideoTranscript(data: GetVideoTranscriptRequest): Promise<rpc.Response<GetVideoTranscriptResponse>> {
    return await rpc.call<GetVideoTranscriptResponse>('RemoveVideoTranscript', JSON.stringify(data));
}

export async function GetFaceReview(data: GetFaceReviewRequest): Promise<rpc.Response<GetFaceReviewResponse>> {
    return await rpc.call<GetFaceReviewResponse>('GetFaceReview', JSON.stringify(data));
}

export async function GetFaceReviewCount(data: GetFaceReviewCountRequest): Promise<rpc.Response<GetFaceReviewCountResponse>> {
    return await rpc.call<GetFaceReviewCountResponse>('GetFaceReviewCount', JSON.stringify(data));
}

export async function GetPhotoFaces(data: GetPhotoFacesRequest): Promise<rpc.Response<GetPhotoFacesResponse>> {
    return await rpc.call<GetPhotoFacesResponse>('GetPhotoFaces', JSON.stringify(data));
}

export async function AssignFaces(data: AssignFacesRequest): Promise<rpc.Response<AssignFacesResponse>> {
    return await rpc.call<AssignFacesResponse>('AssignFaces', JSON.stringify(data));
}

export async function RejectFaces(data: FaceIdsRequest): Promise<rpc.Response<FaceIdsResponse>> {
    return await rpc.call<FaceIdsResponse>('RejectFaces', JSON.stringify(data));
}

export async function DismissFaces(data: FaceIdsRequest): Promise<rpc.Response<FaceIdsResponse>> {
    return await rpc.call<FaceIdsResponse>('DismissFaces', JSON.stringify(data));
}

export async function ListFamilyPlaces(data: ListFamilyPlacesRequest): Promise<rpc.Response<ListFamilyPlacesResponse>> {
    return await rpc.call<ListFamilyPlacesResponse>('ListFamilyPlaces', JSON.stringify(data));
}

export async function SaveFamilyPlace(data: SaveFamilyPlaceRequest): Promise<rpc.Response<SaveFamilyPlaceResponse>> {
    return await rpc.call<SaveFamilyPlaceResponse>('SaveFamilyPlace', JSON.stringify(data));
}

export async function DeleteFamilyPlace(data: DeleteFamilyPlaceRequest): Promise<rpc.Response<Empty>> {
    return await rpc.call<Empty>('DeleteFamilyPlace', JSON.stringify(data));
}

export async function ListPhotoPlaces(data: Empty): Promise<rpc.Response<ListPhotoPlacesResponse>> {
    return await rpc.call<ListPhotoPlacesResponse>('ListPhotoPlaces', JSON.stringify(data));
}

export async function Search(data: SearchRequest): Promise<rpc.Response<SearchResponse>> {
    return await rpc.call<SearchResponse>('Search', JSON.stringify(data));
}

export async function GetTagSuggestions(data: Empty): Promise<rpc.Response<GetTagSuggestionsResponse>> {
    return await rpc.call<GetTagSuggestionsResponse>('GetTagSuggestions', JSON.stringify(data));
}

export async function AcceptTagSuggestions(data: SuggestionIdsRequest): Promise<rpc.Response<SuggestionIdsResponse>> {
    return await rpc.call<SuggestionIdsResponse>('AcceptTagSuggestions', JSON.stringify(data));
}

export async function RejectTagSuggestions(data: SuggestionIdsRequest): Promise<rpc.Response<SuggestionIdsResponse>> {
    return await rpc.call<SuggestionIdsResponse>('RejectTagSuggestions', JSON.stringify(data));
}

export async function SuggestMilestoneCategory(data: SuggestMilestoneCategoryRequest): Promise<rpc.Response<SuggestMilestoneCategoryResponse>> {
    return await rpc.call<SuggestMilestoneCategoryResponse>('SuggestMilestoneCategory', JSON.stringify(data));
}

export async function SuggestMilestonePhotos(data: SuggestMilestonePhotosRequest): Promise<rpc.Response<SuggestMilestonePhotosResponse>> {
    return await rpc.call<SuggestMilestonePhotosResponse>('SuggestMilestonePhotos', JSON.stringify(data));
}

export async function GetMilestoneMatches(data: GetMilestoneMatchesRequest): Promise<rpc.Response<GetMilestoneMatchesResponse>> {
    return await rpc.call<GetMilestoneMatchesResponse>('GetMilestoneMatches', JSON.stringify(data));
}

export async function GetPersonPhotoInsights(data: GetPersonPhotoInsightsRequest): Promise<rpc.Response<GetPersonPhotoInsightsResponse>> {
    return await rpc.call<GetPersonPhotoInsightsResponse>('GetPersonPhotoInsights', JSON.stringify(data));
}

export async function GetDashboard(data: GetDashboardRequest): Promise<rpc.Response<GetDashboardResponse>> {
    return await rpc.call<GetDashboardResponse>('GetDashboard', JSON.stringify(data));
}

export async function ListOpenEvents(data: ListOpenEventsRequest): Promise<rpc.Response<ListOpenEventsResponse>> {
    return await rpc.call<ListOpenEventsResponse>('ListOpenEvents', JSON.stringify(data));
}

export async function GetMemories(data: GetMemoriesRequest): Promise<rpc.Response<GetMemoriesResponse>> {
    return await rpc.call<GetMemoriesResponse>('GetMemories', JSON.stringify(data));
}

export async function GetSameAge(data: GetSameAgeRequest): Promise<rpc.Response<GetSameAgeResponse>> {
    return await rpc.call<GetSameAgeResponse>('GetSameAge', JSON.stringify(data));
}

export async function ListBooks(data: ListBooksRequest): Promise<rpc.Response<ListBooksResponse>> {
    return await rpc.call<ListBooksResponse>('ListBooks', JSON.stringify(data));
}

export async function GetBookSources(data: GetBookSourcesRequest): Promise<rpc.Response<GetBookSourcesResponse>> {
    return await rpc.call<GetBookSourcesResponse>('GetBookSources', JSON.stringify(data));
}

export async function GetBook(data: GetBookRequest): Promise<rpc.Response<GetBookResponse>> {
    return await rpc.call<GetBookResponse>('GetBook', JSON.stringify(data));
}

export async function CreateBook(data: CreateBookRequest): Promise<rpc.Response<BookResponse>> {
    return await rpc.call<BookResponse>('CreateBook', JSON.stringify(data));
}

export async function UpdateBook(data: UpdateBookRequest): Promise<rpc.Response<BookResponse>> {
    return await rpc.call<BookResponse>('UpdateBook', JSON.stringify(data));
}

export async function DeleteBook(data: DeleteBookRequest): Promise<rpc.Response<DeleteBookResponse>> {
    return await rpc.call<DeleteBookResponse>('DeleteBook', JSON.stringify(data));
}

export async function ListVideoClips(data: ListVideoClipsRequest): Promise<rpc.Response<ListVideoClipsResponse>> {
    return await rpc.call<ListVideoClipsResponse>('ListVideoClips', JSON.stringify(data));
}

export async function CreateVideoClip(data: CreateVideoClipRequest): Promise<rpc.Response<VideoClipResponse>> {
    return await rpc.call<VideoClipResponse>('CreateVideoClip', JSON.stringify(data));
}

export async function UpdateVideoClip(data: UpdateVideoClipRequest): Promise<rpc.Response<VideoClipResponse>> {
    return await rpc.call<VideoClipResponse>('UpdateVideoClip', JSON.stringify(data));
}

export async function DeleteVideoClip(data: DeleteVideoClipRequest): Promise<rpc.Response<DeleteVideoClipResponse>> {
    return await rpc.call<DeleteVideoClipResponse>('DeleteVideoClip', JSON.stringify(data));
}

export async function GetEventHighlights(data: EventHighlightsRequest): Promise<rpc.Response<EventHighlightsResponse>> {
    return await rpc.call<EventHighlightsResponse>('GetEventHighlights', JSON.stringify(data));
}

export async function SetHighlights(data: SetHighlightsRequest): Promise<rpc.Response<SetHighlightsResponse>> {
    return await rpc.call<SetHighlightsResponse>('SetHighlights', JSON.stringify(data));
}

export async function ImportData(data: ImportDataRequest): Promise<rpc.Response<ImportDataResponse>> {
    return await rpc.call<ImportDataResponse>('ImportData', JSON.stringify(data));
}

export async function BeginArchiveImport(data: BeginArchiveImportRequest): Promise<rpc.Response<BeginArchiveImportResponse>> {
    return await rpc.call<BeginArchiveImportResponse>('BeginArchiveImport', JSON.stringify(data));
}

export async function CompleteArchiveImport(data: CompleteArchiveImportRequest): Promise<rpc.Response<ArchiveImportStatus>> {
    return await rpc.call<ArchiveImportStatus>('CompleteArchiveImport', JSON.stringify(data));
}

export async function GetArchiveImportStatus(data: GetArchiveImportStatusRequest): Promise<rpc.Response<ArchiveImportStatus>> {
    return await rpc.call<ArchiveImportStatus>('GetArchiveImportStatus', JSON.stringify(data));
}

export async function GetArchiveExportSizes(data: GetArchiveExportSizesRequest): Promise<rpc.Response<GetArchiveExportSizesResponse>> {
    return await rpc.call<GetArchiveExportSizesResponse>('GetArchiveExportSizes', JSON.stringify(data));
}

export async function ListAllUsers(data: Empty): Promise<rpc.Response<ListAllUsersResponse>> {
    return await rpc.call<ListAllUsersResponse>('ListAllUsers', JSON.stringify(data));
}

export async function SetFamilyStorageQuota(data: SetFamilyStorageQuotaRequest): Promise<rpc.Response<Empty>> {
    return await rpc.call<Empty>('SetFamilyStorageQuota', JSON.stringify(data));
}

export async function GetPhotoStats(data: GetPhotoStatsRequest): Promise<rpc.Response<GetPhotoStatsResponse>> {
    return await rpc.call<GetPhotoStatsResponse>('GetPhotoStats', JSON.stringify(data));
}

export async function ReprocessAllPhotos(data: ReprocessAllPhotosRequest): Promise<rpc.Response<ReprocessAllPhotosResponse>> {
    return await rpc.call<ReprocessAllPhotosResponse>('ReprocessAllPhotos', JSON.stringify(data));
}

export async function GetPhotoProcessingStats(data: Empty): Promise<rpc.Response<ProcessingStats>> {
    return await rpc.call<ProcessingStats>('GetPhotoProcessingStats', JSON.stringify(data));
}

export async function GetAnalysisStats(data: Empty): Promise<rpc.Response<AnalysisWorkerStats>> {
    return await rpc.call<AnalysisWorkerStats>('GetAnalysisStats', JSON.stringify(data));
}

export async function ReanalyzeAllPhotos(data: ReanalyzeAllPhotosRequest): Promise<rpc.Response<ReanalyzeAllPhotosResponse>> {
    return await rpc.call<ReanalyzeAllPhotosResponse>('ReanalyzeAllPhotos', JSON.stringify(data));
}

export async function CheckPhotoConsistency(data: CheckPhotoConsistencyRequest): Promise<rpc.Response<PhotoConsistencyReport>> {
    return await rpc.call<PhotoConsistencyReport>('CheckPhotoConsistency', JSON.stringify(data));
}

export async function GetLogFiles(data: Empty): Promise<rpc.Response<GetLogFilesResponse>> {
    return await rpc.call<GetLogFilesResponse>('GetLogFiles', JSON.stringify(data));
}

export async function GetLogContent(data: GetLogContentRequest): Promise<rpc.Response<GetLogContentResponse>> {
    return await rpc.call<GetLogContentResponse>('GetLogContent', JSON.stringify(data));
}

export async function LookupLogReference(data: LookupLogReferenceRequest): Promise<rpc.Response<LookupLogReferenceResponse>> {
    return await rpc.call<LookupLogReferenceResponse>('LookupLogReference', JSON.stringify(data));
}

export async function GetLogStats(data: Empty): Promise<rpc.Response<GetLogStatsResponse>> {
    return await rpc.call<GetLogStatsResponse>('GetLogStats', JSON.stringify(data));
}

export async function GetPushStatus(data: Empty): Promise<rpc.Response<GetPushStatusResponse>> {
    return await rpc.call<GetPushStatusResponse>('GetPushStatus', JSON.stringify(data));
}

export async function ListPushDevices(data: Empty): Promise<rpc.Response<ListPushDevicesResponse>> {
    return await rpc.call<ListPushDevicesResponse>('ListPushDevices', JSON.stringify(data));
}

export async function SendTestPushNotification(data: SendTestPushRequest): Promise<rpc.Response<SendTestPushResponse>> {
    return await rpc.call<SendTestPushResponse>('SendTestPushNotification', JSON.stringify(data));
}

export async function ListSeedRuns(data: Empty): Promise<rpc.Response<ListSeedRunsResponse>> {
    return await rpc.call<ListSeedRunsResponse>('ListSeedRuns', JSON.stringify(data));
}

export async function CreateSeedData(data: CreateSeedDataRequest): Promise<rpc.Response<CreateSeedDataResponse>> {
    return await rpc.call<CreateSeedDataResponse>('CreateSeedData', JSON.stringify(data));
}

export async function RemoveSeedData(data: RemoveSeedDataRequest): Promise<rpc.Response<RemoveSeedDataResponse>> {
    return await rpc.call<RemoveSeedDataResponse>('RemoveSeedData', JSON.stringify(data));
}

export async function GetAnalyticsOverview(data: Empty): Promise<rpc.Response<AnalyticsOverviewResponse>> {
    return await rpc.call<AnalyticsOverviewResponse>('GetAnalyticsOverview', JSON.stringify(data));
}

export async function GetUserAnalytics(data: Empty): Promise<rpc.Response<UserAnalyticsResponse>> {
    return await rpc.call<UserAnalyticsResponse>('GetUserAnalytics', JSON.stringify(data));
}

export async function GetContentAnalytics(data: Empty): Promise<rpc.Response<ContentAnalyticsResponse>> {
    return await rpc.call<ContentAnalyticsResponse>('GetContentAnalytics', JSON.stringify(data));
}

export async function GetSystemAnalytics(data: Empty): Promise<rpc.Response<SystemAnalyticsResponse>> {
    return await rpc.call<SystemAnalyticsResponse>('GetSystemAnalytics', JSON.stringify(data));
}

export async function GetSystemHealth(data: Empty): Promise<rpc.Response<SystemHealthResponse>> {
    return await rpc.call<SystemHealthResponse>('GetSystemHealth', JSON.stringify(data));
}

export async function ReviewLogFailures(data: ReviewLogFailuresRequest): Promise<rpc.Response<SystemHealthResponse>> {
    return await rpc.call<SystemHealthResponse>('ReviewLogFailures', JSON.stringify(data));
}

export async function GetWeeklyDigest(data: Empty): Promise<rpc.Response<WeeklyDigestResponse>> {
    return await rpc.call<WeeklyDigestResponse>('GetWeeklyDigest', JSON.stringify(data));
}

export async function GetHostMetrics(data: Empty): Promise<rpc.Response<HostMetricsResponse>> {
    return await rpc.call<HostMetricsResponse>('GetHostMetrics', JSON.stringify(data));
}

export async function RequeueStuckPhotos(data: RequeueStuckPhotosRequest): Promise<rpc.Response<RequeueStuckPhotosResponse>> {
    return await rpc.call<RequeueStuckPhotosResponse>('RequeueStuckPhotos', JSON.stringify(data));
}

export async function RevokeUserSessions(data: RevokeUserSessionsRequest): Promise<rpc.Response<RevokeUserSessionsResponse>> {
    return await rpc.call<RevokeUserSessionsResponse>('RevokeUserSessions', JSON.stringify(data));
}

export async function VerifyBackupPath(data: VerifyBackupPathRequest): Promise<rpc.Response<VerifyBackupPathResponse>> {
    return await rpc.call<VerifyBackupPathResponse>('VerifyBackupPath', JSON.stringify(data));
}

export async function GetMailStats(data: GetMailStatsRequest): Promise<rpc.Response<MailWorkerStats>> {
    return await rpc.call<MailWorkerStats>('GetMailStats', JSON.stringify(data));
}

export async function ResendPasswordReset(data: ResendPasswordResetRequest): Promise<rpc.Response<ResendPasswordResetResponse>> {
    return await rpc.call<ResendPasswordResetResponse>('ResendPasswordReset', JSON.stringify(data));
}

export async function VerifyEmail(data: VerifyEmailRequest): Promise<rpc.Response<VerifyEmailResponse>> {
    return await rpc.call<VerifyEmailResponse>('VerifyEmail', JSON.stringify(data));
}

export async function ResendVerificationEmail(data: Empty): Promise<rpc.Response<ResendVerificationResponse>> {
    return await rpc.call<ResendVerificationResponse>('ResendVerificationEmail', JSON.stringify(data));
}

export async function GetDiagnostics(data: Empty): Promise<rpc.Response<DiagnosticsResponse>> {
    return await rpc.call<DiagnosticsResponse>('GetDiagnostics', JSON.stringify(data));
}

export async function RegisterPushDevice(data: RegisterPushDeviceRequest): Promise<rpc.Response<RegisterPushDeviceResponse>> {
    return await rpc.call<RegisterPushDeviceResponse>('RegisterPushDevice', JSON.stringify(data));
}

export async function UnregisterPushDevice(data: UnregisterPushDeviceRequest): Promise<rpc.Response<UnregisterPushDeviceResponse>> {
    return await rpc.call<UnregisterPushDeviceResponse>('UnregisterPushDevice', JSON.stringify(data));
}

export async function GetNotificationPreferences(data: Empty): Promise<rpc.Response<NotificationPreferencesResponse>> {
    return await rpc.call<NotificationPreferencesResponse>('GetNotificationPreferences', JSON.stringify(data));
}

export async function UpdateNotificationPreferences(data: UpdateNotificationPreferencesRequest): Promise<rpc.Response<UpdateNotificationPreferencesResponse>> {
    return await rpc.call<UpdateNotificationPreferencesResponse>('UpdateNotificationPreferences', JSON.stringify(data));
}

export async function CheckMobileVersion(data: CheckMobileVersionRequest): Promise<rpc.Response<CheckMobileVersionResponse>> {
    return await rpc.call<CheckMobileVersionResponse>('CheckMobileVersion', JSON.stringify(data));
}

export async function AdminGetMobileVersions(data: Empty): Promise<rpc.Response<AdminGetMobileVersionsResponse>> {
    return await rpc.call<AdminGetMobileVersionsResponse>('AdminGetMobileVersions', JSON.stringify(data));
}

export async function AdminSetMobileVersion(data: AdminSetMobileVersionRequest): Promise<rpc.Response<AdminSetMobileVersionResponse>> {
    return await rpc.call<AdminSetMobileVersionResponse>('AdminSetMobileVersion', JSON.stringify(data));
}

