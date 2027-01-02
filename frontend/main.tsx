import * as vlens from "vlens";
import { getRoute, replaceRoute, setErrorView, type RouteHandler } from "vlens/core";
import { navigate } from "./lib/navigate";
import { guardHandledLinkClicks } from "./lib/linkGuard";
import * as rpc from "vlens/rpc";
import * as preact from "preact";
import * as server from "./server";
import * as auth from "./lib/authCache";
import { restoreSession } from "./lib/authHelpers";
import { classifyError } from "./lib/errorDisplay";
import { ErrorDisplay } from "./components/ErrorDisplay";
import { Header, Footer } from "./layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installGlobalErrorHandlers } from "./lib/clientErrors";
import { LEGACY_PREFIXES, legacyRedirect } from "./lib/appNav";
import "./styles/global";
import "./components/icon-styles";

function customErrorView(route: string, prefix: string, error: string): preact.ComponentChild {
  if (error === server.ErrAuthFailure) {
    auth.clearAuth();

    setTimeout(() => {
      navigate("/");
    }, 0);

    return preact.h("div", { className: "auth-failure-redirect" }, [
      preact.h("p", {}, "Redirecting to login..."),
    ]);
  }

  return (
    <div>
      <Header isHome={false} />
      <main id="app">
        <ErrorDisplay error={classifyError(error)} />
      </main>
      <Footer />
    </div>
  );
}

// Keyed by route so a crash on one page does not leave the boundary latched
// after navigating away.
function guarded<Data>(prefix: string, load: () => Promise<RouteHandler<Data>>) {
  return vlens.routeHandler<Data>(prefix, async () => {
    const mod = await load();
    return {
      fetch: mod.fetch,
      view: (route: string, viewPrefix: string, data: Data) => (
        <ErrorBoundary key={route}>{mod.view(route, viewPrefix, data)}</ErrorBoundary>
      ),
    };
  });
}

const signedOut = {};

// authed is guarded for pages that need a session: it restores one before
// the page's fetch, and sends a signed-out visitor to sign in from the view,
// since a route change made during a fetch is lost.
function authed<Data>(prefix: string, load: () => Promise<RouteHandler<Data>>) {
  return guarded<Data | typeof signedOut>(prefix, async () => {
    const mod = await load();
    return {
      fetch: async (route: string, fetchPrefix: string) =>
        (await restoreSession()) ? mod.fetch(route, fetchPrefix) : rpc.ok(signedOut),
      view: (route: string, viewPrefix: string, data: Data | typeof signedOut) => {
        if (data !== signedOut) return mod.view(route, viewPrefix, data as Data);
        setTimeout(() => replaceRoute("/login"), 0);
        return null;
      },
    };
  });
}

function redirect(prefix: string) {
  return vlens.routeHandler<{}>(prefix, async () => ({
    fetch: async () => rpc.ok({}),
    view: (route: string) => {
      setTimeout(() => replaceRoute(legacyRedirect(route) ?? "/dashboard"), 0);
      return null;
    },
  }));
}

async function main() {
  setErrorView(customErrorView);
  installGlobalErrorHandlers();

  const legacyTarget = legacyRedirect(getRoute());
  if (legacyTarget) {
    history.replaceState(null, "", legacyTarget);
  }

  guardHandledLinkClicks();
  vlens.initRoutes([
    ...LEGACY_PREFIXES.map(redirect),
    guarded("/profile/", () => import("@app/pages/profile/profile")),
    guarded("/create-account", () => import("@app/pages/auth/create-account")),
    guarded("/login", () => import("@app/pages/auth/login")),
    guarded("/forgot-password", () => import("@app/pages/auth/forgot-password")),
    guarded("/reset-password", () => import("@app/pages/auth/reset-password")),
    guarded("/verify-email", () => import("@app/pages/auth/verify-email")),
    guarded("/dashboard", () => import("@app/pages/dashboard/dashboard")),
    guarded("/explore", () => import("@app/pages/explore/explore")),
    guarded("/same-age", () => import("@app/pages/same-age/same-age")),
    guarded("/books", () => import("@app/pages/books/books")),
    guarded("/book/", () => import("@app/pages/books/book")),
    guarded("/edit-book/", () => import("@app/pages/books/edit-book")),
    guarded("/new-book", () => import("@app/pages/books/new-book")),
    guarded("/interviews", () => import("@app/pages/interviews/interviews")),
    guarded("/interview-questions", () => import("@app/pages/interviews/questions")),
    guarded("/interview/new/", () => import("@app/pages/interviews/setup")),
    guarded("/interview/past/", () => import("@app/pages/interviews/past")),
    guarded("/interview/import", () => import("@app/pages/interviews/import")),
    guarded("/interview/compare", () => import("@app/pages/interviews/compare")),
    guarded("/interview/", () => import("@app/pages/interviews/interview")),
    guarded("/milestone/", () => import("@app/pages/milestones/view-milestone")),
    guarded("/history", () => import("@app/pages/history/history")),
    guarded("/search", () => import("@app/pages/search/search")),
    guarded("/chat", () => import("@app/pages/chat/chat")),
    guarded("/settings", () => import("@app/pages/settings/settings")),
    authed("/people", () => import("@app/pages/people/people")),
    authed("/tree/", () => import("@app/pages/people/tree")),
    guarded("/add-person", () => import("@app/pages/people/add-person")),
    guarded("/edit-person/", () => import("@app/pages/people/edit-person")),
    guarded("/add-growth", () => import("@app/pages/growth/add-growth")),
    guarded("/edit-growth", () => import("@app/pages/growth/edit-growth")),
    guarded("/view-growth", () => import("@app/pages/growth/view-growth")),
    guarded("/growth", () => import("@app/pages/growth/family-chart")),
    guarded("/add-milestone", () => import("@app/pages/milestones/add-milestone")),
    guarded("/edit-milestone", () => import("@app/pages/milestones/edit-milestone")),
    guarded("/photos", () => import("@app/pages/photos/family-photos")),
    guarded("/add-photo", () => import("@app/pages/photos/add-photo")),
    guarded("/view-photo", () => import("@app/pages/photos/view-photo")),
    guarded("/edit-photo", () => import("@app/pages/photos/edit-photo")),
    authed("/season/", () => import("@app/pages/activities/season")),
    authed("/competition/", () => import("@app/pages/activities/competition")),
    guarded("/routine/", () => import("@app/pages/activities/routine")),
    guarded("/activities", () => import("@app/pages/activities/activities")),
    guarded("/faces", () => import("@app/pages/faces/faces")),
    guarded("/suggestions", () => import("@app/pages/suggestions/suggestions")),
    guarded("/manage-tags", () => import("@app/pages/tags/manage-tags")),
    guarded("/family-page", () => import("@app/pages/family-page/edit-family-page")),
    guarded("/import", () => import("@app/pages/settings/import")),
    guarded("/admin/users", () => import("@app/pages/admin/users")),
    guarded("/admin/photos", () => import("@app/pages/admin/photos")),
    guarded("/admin/logs", () => import("@app/pages/admin/logs")),
    guarded("/admin/analytics", () => import("@app/pages/admin/analytics")),
    guarded("/admin/push", () => import("@app/pages/admin/push")),
    guarded("/admin/app-versions", () => import("@app/pages/admin/app-versions")),
    guarded("/admin/seed", () => import("@app/pages/admin/seed")),
    guarded("/admin", () => import("@app/pages/admin/admin")),
    guarded("/recap/", () => import("@app/pages/recap/recap")),
    guarded("/f/", () => import("@app/pages/family-page/public-page")),
    guarded("/privacy", () => import("@app/pages/legal/privacy")),
    guarded("/terms", () => import("@app/pages/legal/terms")),
    guarded("/support", () => import("@app/pages/legal/support")),
    guarded("/", () => import("@app/pages/home/home")),
  ]);
}

main();
