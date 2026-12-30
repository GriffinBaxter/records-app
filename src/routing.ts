import type { LibraryFacet } from "./library-facets";
import {
  defaultSortFor,
  sortAvailableFor,
  type LibrarySort,
} from "./library-entries";

export type AppView = "now" | "library" | "stats";

export interface AppRoute {
  view: AppView;
  facet: LibraryFacet;
  query: string;
  platform: string;
  source: string;
  sort: LibrarySort | null;
  game: string | null;
}

export interface ParsedAppLocation {
  route: AppRoute;
  recognized: boolean;
}

const FACET_PATHS: Record<LibraryFacet, string> = {
  all: "/library",
  in_progress: "/library/playing",
  backlog: "/library/backlog",
  completed: "/library/completed",
  abandoned: "/library/abandoned",
};

function emptyRoute(): AppRoute {
  return {
    view: "now",
    facet: "all",
    query: "",
    platform: "",
    source: "",
    sort: null,
    game: null,
  };
}

export function parseAppLocation(
  pathname: string,
  search: string,
): ParsedAppLocation {
  const path = pathname.replace(/\/+$/, "") || "/";
  const route = emptyRoute();
  let recognized = true;

  if (path === "/" || path === "/now") {
    return { route, recognized: true };
  }
  if (path === "/stats") {
    route.view = "stats";
    return { route, recognized: true };
  }

  let facet: LibraryFacet | null = null;
  if (path === "/library" || path === "/library/all") {
    facet = "all";
  } else if (path === "/library/playing") {
    facet = "in_progress";
  } else if (path === "/library/backlog") {
    facet = "backlog";
  } else if (path === "/library/completed") {
    facet = "completed";
  } else if (path === "/library/abandoned") {
    facet = "abandoned";
  }

  if (!facet) {
    return { route, recognized: false };
  }

  const params = new URLSearchParams(search);
  route.view = "library";
  route.facet = facet;
  route.query = params.get("q") ?? "";
  route.platform = params.get("platform") ?? "";
  route.source = params.get("source") ?? "";
  const sortParam = params.get("sort");
  if (sortParam && sortAvailableFor(facet, sortParam as LibrarySort)) {
    route.sort = sortParam as LibrarySort;
  }
  const game = params.get("game");
  route.game = game ? game : null;
  return { route, recognized };
}

export function buildAppUrl(route: AppRoute): string {
  if (route.view === "now") {
    return "/";
  }
  if (route.view === "stats") {
    return "/stats";
  }

  const path = FACET_PATHS[route.facet] ?? "/library";
  const params = new URLSearchParams();
  if (route.query) {
    params.set("q", route.query);
  }
  if (route.platform) {
    params.set("platform", route.platform);
  }
  if (route.source) {
    params.set("source", route.source);
  }
  if (
    route.sort &&
    sortAvailableFor(route.facet, route.sort) &&
    route.sort !== defaultSortFor(route.facet)
  ) {
    params.set("sort", route.sort);
  }
  if (route.game) {
    params.set("game", route.game);
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
