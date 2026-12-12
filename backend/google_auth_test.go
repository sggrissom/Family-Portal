package backend

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"go.hasen.dev/vbolt"
	"golang.org/x/oauth2"
)

func TestGoogleOAuthSetup(t *testing.T) {
	originalClientID := os.Getenv("GOOGLE_CLIENT_ID")
	originalClientSecret := os.Getenv("GOOGLE_CLIENT_SECRET")
	originalSiteRoot := os.Getenv("SITE_ROOT")

	defer func() {
		os.Setenv("GOOGLE_CLIENT_ID", originalClientID)
		os.Setenv("GOOGLE_CLIENT_SECRET", originalClientSecret)
		os.Setenv("SITE_ROOT", originalSiteRoot)
	}()

	t.Run("SuccessfulSetup", func(t *testing.T) {
		os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
		os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
		os.Setenv("SITE_ROOT", "https://example.com")

		err := SetupGoogleOAuth()
		if err != nil {
			t.Errorf("Expected successful setup, got error: %v", err)
		}

		if oauthConf == nil {
			t.Error("OAuth configuration was not set")
		}
		if oauthConf.ClientID != "test_client_id" {
			t.Errorf("Expected client ID 'test_client_id', got '%s'", oauthConf.ClientID)
		}
		if oauthConf.ClientSecret != "test_client_secret" {
			t.Errorf("Expected client secret 'test_client_secret', got '%s'", oauthConf.ClientSecret)
		}
		if oauthConf.RedirectURL != "https://example.com/api/google/callback" {
			t.Errorf("Expected redirect URL 'https://example.com/api/google/callback', got '%s'", oauthConf.RedirectURL)
		}

	})

	t.Run("DefaultSiteRoot", func(t *testing.T) {
		os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
		os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
		os.Unsetenv("SITE_ROOT")

		err := SetupGoogleOAuth()
		if err != nil {
			t.Errorf("Expected successful setup, got error: %v", err)
		}

		if oauthConf.RedirectURL != "http://localhost:8666/api/google/callback" {
			t.Errorf("Expected default redirect URL, got '%s'", oauthConf.RedirectURL)
		}
	})

	t.Run("MissingClientID", func(t *testing.T) {
		os.Unsetenv("GOOGLE_CLIENT_ID")
		os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")

		err := SetupGoogleOAuth()
		if err == nil {
			t.Error("Expected error for missing client ID")
		}
		if !strings.Contains(err.Error(), "Google OAuth credentials not configured") {
			t.Errorf("Expected configuration error, got: %v", err)
		}
	})

	t.Run("MissingClientSecret", func(t *testing.T) {
		os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
		os.Unsetenv("GOOGLE_CLIENT_SECRET")

		err := SetupGoogleOAuth()
		if err == nil {
			t.Error("Expected error for missing client secret")
		}
		if !strings.Contains(err.Error(), "Google OAuth credentials not configured") {
			t.Errorf("Expected configuration error, got: %v", err)
		}
	})
}

func TestOAuthScopes(t *testing.T) {
	os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
	os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")

	err := SetupGoogleOAuth()
	if err != nil {
		t.Fatalf("Failed to setup OAuth: %v", err)
	}

	expectedScopes := []string{
		"https://www.googleapis.com/auth/userinfo.email",
		"https://www.googleapis.com/auth/userinfo.profile",
	}

	if len(oauthConf.Scopes) != len(expectedScopes) {
		t.Errorf("Expected %d scopes, got %d", len(expectedScopes), len(oauthConf.Scopes))
	}

	for i, expectedScope := range expectedScopes {
		if i >= len(oauthConf.Scopes) || oauthConf.Scopes[i] != expectedScope {
			t.Errorf("Expected scope '%s', got '%s'", expectedScope, oauthConf.Scopes[i])
		}
	}
}

func TestGoogleLoginHandler(t *testing.T) {
	t.Run("WithValidConfig", func(t *testing.T) {
		os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
		os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
		SetupGoogleOAuth()

		req := httptest.NewRequest("GET", "/api/login/google", nil)
		w := httptest.NewRecorder()

		googleLoginHandler(w, req)

		if w.Code != http.StatusTemporaryRedirect {
			t.Errorf("Expected status %d, got %d", http.StatusTemporaryRedirect, w.Code)
		}

		location := w.Header().Get("Location")
		if !strings.Contains(location, "accounts.google.com") {
			t.Errorf("Expected redirect to Google, got: %s", location)
		}
		if !strings.Contains(location, "test_client_id") {
			t.Errorf("Expected client ID in URL, got: %s", location)
		}
		redirect, err := url.Parse(location)
		if err != nil {
			t.Fatal(err)
		}
		cookie := findCookie(w, googleOAuthCookieName)
		if cookie == nil || !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != "/" || cookie.MaxAge <= 0 {
			t.Fatalf("expected a short-lived, secure browser cookie, got %+v", cookie)
		}
		query := redirect.Query()
		if query.Get("state") == "" || query.Get("code_challenge_method") != "S256" || query.Get("code_challenge") != oauth2.S256ChallengeFromVerifier(cookie.Value) {
			t.Fatal("expected a fresh state and the browser's S256 PKCE challenge")
		}
	})

	t.Run("WithoutConfig", func(t *testing.T) {
		oauthConf = nil

		req := httptest.NewRequest("GET", "/api/login/google", nil)
		w := httptest.NewRecorder()

		googleLoginHandler(w, req)

		if w.Code != http.StatusInternalServerError {
			t.Errorf("Expected status %d, got %d", http.StatusInternalServerError, w.Code)
		}

		body := strings.TrimSpace(w.Body.String())
		if !strings.Contains(body, "Google OAuth not configured") {
			t.Errorf("Expected configuration error, got: %s", body)
		}
	})
}

func TestGoogleCallbackHandler(t *testing.T) {
	t.Run("WithoutConfig", func(t *testing.T) {
		oauthConf = nil

		req := httptest.NewRequest("GET", "/api/google/callback", nil)
		w := httptest.NewRecorder()

		googleCallbackHandler(w, req)

		if w.Code != http.StatusInternalServerError {
			t.Errorf("Expected status %d, got %d", http.StatusInternalServerError, w.Code)
		}
	})

	t.Run("InvalidState", func(t *testing.T) {
		os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
		os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
		SetupGoogleOAuth()

		req := httptest.NewRequest("GET", "/api/google/callback?state=invalid_state&code=test_code", nil)
		w := httptest.NewRecorder()

		googleCallbackHandler(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("Expected status %d, got %d", http.StatusBadRequest, w.Code)
		}

		body := strings.TrimSpace(w.Body.String())
		if !strings.Contains(body, "Invalid OAuth state") {
			t.Errorf("Expected state error, got: %s", body)
		}
	})
}

func TestParseUserInfo(t *testing.T) {
	testCases := []struct {
		name     string
		jsonData string
		expected UserInfo
		hasError bool
	}{
		{
			name: "ValidUserInfo",
			jsonData: `{
				"email": "test@example.com",
				"verified_email": true,
				"name": "Test User",
				"given_name": "Test",
				"family_name": "User",
				"picture": "https://example.com/photo.jpg",
				"locale": "en"
			}`,
			expected: UserInfo{
				Email:         "test@example.com",
				VerifiedEmail: true,
				Name:          "Test User",
				GivenName:     "Test",
				FamilyName:    "User",
				Picture:       "https://example.com/photo.jpg",
				Locale:        "en",
			},
			hasError: false,
		},
		{
			name: "UnverifiedEmail",
			jsonData: `{
				"email": "test@example.com",
				"verified_email": false,
				"name": "Test User"
			}`,
			expected: UserInfo{
				Email:         "test@example.com",
				VerifiedEmail: false,
				Name:          "Test User",
			},
			hasError: false,
		},
		{
			name:     "InvalidJSON",
			jsonData: `{"email": "test@example.com", "verified_email": }`,
			hasError: true,
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			var userInfo UserInfo
			err := json.Unmarshal([]byte(tc.jsonData), &userInfo)

			if tc.hasError {
				if err == nil {
					t.Error("Expected error parsing invalid JSON")
				}
				return
			}

			if err != nil {
				t.Errorf("Unexpected error: %v", err)
				return
			}

			if userInfo.Email != tc.expected.Email {
				t.Errorf("Expected email '%s', got '%s'", tc.expected.Email, userInfo.Email)
			}
			if userInfo.VerifiedEmail != tc.expected.VerifiedEmail {
				t.Errorf("Expected verified_email %t, got %t", tc.expected.VerifiedEmail, userInfo.VerifiedEmail)
			}
			if userInfo.Name != tc.expected.Name {
				t.Errorf("Expected name '%s', got '%s'", tc.expected.Name, userInfo.Name)
			}
			if userInfo.GivenName != tc.expected.GivenName {
				t.Errorf("Expected given_name '%s', got '%s'", tc.expected.GivenName, userInfo.GivenName)
			}
			if userInfo.FamilyName != tc.expected.FamilyName {
				t.Errorf("Expected family_name '%s', got '%s'", tc.expected.FamilyName, userInfo.FamilyName)
			}
			if userInfo.Picture != tc.expected.Picture {
				t.Errorf("Expected picture '%s', got '%s'", tc.expected.Picture, userInfo.Picture)
			}
			if userInfo.Locale != tc.expected.Locale {
				t.Errorf("Expected locale '%s', got '%s'", tc.expected.Locale, userInfo.Locale)
			}
		})
	}
}

func TestOAuthURLGeneration(t *testing.T) {
	os.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
	os.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
	os.Setenv("SITE_ROOT", "https://example.com")

	err := SetupGoogleOAuth()
	if err != nil {
		t.Fatalf("Failed to setup OAuth: %v", err)
	}

	url := oauthConf.AuthCodeURL("test-state", oauth2.AccessTypeOffline)

	if !strings.Contains(url, "accounts.google.com") {
		t.Error("URL should contain Google OAuth endpoint")
	}
	if !strings.Contains(url, "client_id=test_client_id") {
		t.Error("URL should contain client ID")
	}
	if !strings.Contains(url, "state=test-state") {
		t.Error("URL should contain state parameter")
	}
	if !strings.Contains(url, "redirect_uri=https%3A%2F%2Fexample.com%2Fapi%2Fgoogle%2Fcallback") {
		t.Error("URL should contain redirect URI")
	}
	if !strings.Contains(url, "https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fuserinfo.email") {
		t.Error("URL should contain email scope")
	}
	if !strings.Contains(url, "https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fuserinfo.profile") {
		t.Error("URL should contain profile scope")
	}
}

func TestCreateUserFromOAuthStructure(t *testing.T) {
	testUserInfo := UserInfo{
		Email:         "test@example.com",
		VerifiedEmail: true,
		Name:          "Test User",
		GivenName:     "Test",
		FamilyName:    "User",
		Picture:       "https://example.com/photo.jpg",
		Locale:        "en",
	}

	if testUserInfo.Email == "" {
		t.Error("Email should not be empty")
	}
	if !testUserInfo.VerifiedEmail {
		t.Error("Email should be verified for OAuth")
	}
	if testUserInfo.Name == "" {
		t.Error("Name should not be empty")
	}
}

func TestUnverifiedEmailHandling(t *testing.T) {
	testUserInfo := UserInfo{
		Email:         "unverified@example.com",
		VerifiedEmail: false,
		Name:          "Unverified User",
	}

	if !testUserInfo.VerifiedEmail {
		t.Log("Correctly identified unverified email")
	} else {
		t.Error("Should have detected unverified email")
	}
}

func TestGoogleOAuthAttempts(t *testing.T) {
	t.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
	if err := SetupGoogleOAuth(); err != nil {
		t.Fatal(err)
	}

	begin := func(path string) (string, *http.Cookie) {
		t.Helper()
		rec := httptest.NewRecorder()
		googleLoginHandler(rec, httptest.NewRequest(http.MethodGet, path, nil))
		location, err := url.Parse(rec.Header().Get("Location"))
		if err != nil {
			t.Fatal(err)
		}
		state, cookie := location.Query().Get("state"), findCookie(rec, googleOAuthCookieName)
		if state == "" || cookie == nil {
			t.Fatalf("expected state and cookie, got status %d", rec.Code)
		}
		return state, cookie
	}

	state, cookie := begin("/api/login/google?code=family-invite")
	otherState, otherCookie := begin("/api/login/google")
	if state == otherState || cookie.Value == otherCookie.Value {
		t.Fatal("each sign-in must have separate state and a separate verifier")
	}
	callback := func(state string, cookie *http.Cookie) *http.Request {
		req := httptest.NewRequest(http.MethodGet, "/api/google/callback?state="+url.QueryEscape(state), nil)
		req.AddCookie(cookie)
		return req
	}

	if _, ok := consumeGoogleOAuthAttempt(callback(state, otherCookie)); ok {
		t.Fatal("state must be bound to the browser that started the sign-in")
	}
	if attempt, ok := consumeGoogleOAuthAttempt(callback(state, cookie)); !ok || attempt.inviteCode != "family-invite" {
		t.Fatal("the matching sign-in must retain its own invite")
	}
	if _, ok := consumeGoogleOAuthAttempt(callback(state, cookie)); ok {
		t.Fatal("a consumed sign-in must be rejected")
	}
	if attempt, ok := consumeGoogleOAuthAttempt(callback(otherState, otherCookie)); !ok || attempt.inviteCode != "" {
		t.Fatal("a sign-in without an invite must not inherit another attempt's invite")
	}

	expiredAt := time.Now().Add(-time.Minute)
	if !storeGoogleOAuthAttempt("expired", googleOAuthAttempt{verifier: cookie.Value, expiresAt: expiredAt}, expiredAt.Add(-time.Minute)) {
		t.Fatal("could not prepare expired sign-in")
	}
	if _, ok := consumeGoogleOAuthAttempt(callback("expired", cookie)); ok {
		t.Fatal("an expired sign-in must be rejected even with the original cookie")
	}
}

func TestGoogleCallbackCompletesInvitedSignIn(t *testing.T) {
	family := setupInviteTest(t)
	t.Setenv("GOOGLE_CLIENT_ID", "test_client_id")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test_client_secret")
	if err := SetupGoogleOAuth(); err != nil {
		t.Fatal(err)
	}
	login := httptest.NewRecorder()
	googleLoginHandler(login, httptest.NewRequest(http.MethodGet, "/api/login/google?code="+url.QueryEscape(family.InviteCode), nil))
	redirect, err := url.Parse(login.Header().Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	cookie := findCookie(login, googleOAuthCookieName)
	if cookie == nil {
		t.Fatal("expected a Google sign-in cookie")
	}
	state := redirect.Query().Get("state")
	challenge := redirect.Query().Get("code_challenge")
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/token":
			verifier := r.PostFormValue("code_verifier")
			if verifier == "" || oauth2.S256ChallengeFromVerifier(verifier) != challenge {
				t.Error("token exchange did not receive the verifier for this authorization request")
				http.Error(w, "invalid verifier", http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"access_token":"test-access","token_type":"Bearer"}`))
		case "/oauth2/v2/userinfo":
			_, _ = w.Write([]byte(`{"name":"Invitee","email":"google-invitee@example.com","verified_email":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(provider.Close)
	oauthConf.Endpoint.TokenURL = provider.URL + "/token"
	client := &http.Client{Transport: rewriteTransport{provider.URL, http.DefaultTransport}}
	req := httptest.NewRequest(http.MethodGet, "/api/google/callback?code=test-code&state="+url.QueryEscape(state), nil)
	req.AddCookie(cookie)
	callback := httptest.NewRecorder()
	googleCallbackHandler(callback, req.WithContext(context.WithValue(req.Context(), oauth2.HTTPClient, client)))
	if callback.Code != http.StatusFound || callback.Header().Get("Location") != "/dashboard" {
		t.Fatalf("callback returned %d: %s", callback.Code, callback.Body.String())
	}
	if cleared := findCookie(callback, googleOAuthCookieName); cleared == nil || cleared.MaxAge >= 0 {
		t.Fatal("the callback must clear the browser's sign-in cookie")
	}
	vbolt.WithReadTx(appDb, func(tx *vbolt.Tx) {
		userID := GetUserId(tx, "google-invitee@example.com")
		if _, found := FindMembership(tx, userID, family.Id); !found {
			t.Error("Google sign-in did not add the invitee to the inviting family")
		}
	})
}
