import assert from "node:assert/strict";
import test from "node:test";
import { buildAppUrl, parseAppLocation } from "./routing";

test("recognises the main views and library collection paths", () => {
  assert.deepEqual(parseAppLocation("/", "").route.view, "now");
  assert.deepEqual(parseAppLocation("/stats", "").route.view, "stats");
  assert.equal(parseAppLocation("/library", "").route.facet, "all");
  assert.equal(
    parseAppLocation("/library/playing", "").route.facet,
    "in_progress",
  );
  assert.equal(parseAppLocation("/library/backlog", "").route.facet, "backlog");
  assert.equal(
    parseAppLocation("/library/completed", "").route.facet,
    "completed",
  );
  assert.equal(
    parseAppLocation("/library/abandoned", "").route.facet,
    "abandoned",
  );
  assert.equal(parseAppLocation("/library/all", "").route.facet, "all");
  assert.equal(
    parseAppLocation("/library/backlog/", "").route.facet,
    "backlog",
  );
});

test("falls back to Now for unknown paths", () => {
  const parsed = parseAppLocation("/library/unknown", "?q=test");
  assert.equal(parsed.recognized, false);
  assert.equal(parsed.route.view, "now");
  assert.equal(parsed.route.query, "");
});

test("parses library query state including filters, sort and selected game", () => {
  const parsed = parseAppLocation(
    "/library/completed",
    "?q=Outer+Wilds&platform=switch&source=gift&sort=rating&game=Outer+Wilds",
  );
  assert.equal(parsed.recognized, true);
  assert.deepEqual(parsed.route, {
    view: "library",
    facet: "completed",
    query: "Outer Wilds",
    platform: "switch",
    source: "gift",
    sort: "rating",
    game: "Outer Wilds",
  });
});

test("ignores sorts that are not offered for the facet", () => {
  const activity = parseAppLocation("/library", "?sort=rating");
  assert.equal(activity.route.sort, null);
  const backlog = parseAppLocation("/library/backlog", "?sort=finished");
  assert.equal(backlog.route.sort, null);
  const playing = parseAppLocation("/library/playing", "?sort=started");
  assert.equal(playing.route.sort, "started");
});

test("builds clean collection URLs and omits default state", () => {
  const base = {
    view: "library" as const,
    facet: "backlog" as const,
    query: "",
    platform: "",
    source: "",
    sort: null,
    game: null,
  };
  assert.equal(buildAppUrl(base), "/library/backlog");
  assert.equal(
    buildAppUrl({ ...base, facet: "in_progress" }),
    "/library/playing",
  );
  assert.equal(
    buildAppUrl({ ...base, facet: "all", sort: "title-asc" }),
    "/library",
  );
  assert.equal(
    buildAppUrl({ ...base, facet: "completed", sort: "finished" }),
    "/library/completed?sort=finished",
  );
  assert.equal(
    buildAppUrl({ ...base, facet: "all", sort: "rating" }),
    "/library",
  );
  assert.equal(
    buildAppUrl({
      ...base,
      facet: "completed",
      query: "Outer Wilds",
      platform: "switch",
      source: "gift",
      sort: "rating",
      game: "Outer Wilds",
    }),
    "/library/completed?q=Outer+Wilds&platform=switch&source=gift&sort=rating&game=Outer+Wilds",
  );
});

test("round-trips a library URL", () => {
  const url = buildAppUrl({
    view: "library",
    facet: "abandoned",
    query: "a & b",
    platform: "pc",
    source: "steam",
    sort: "title-desc",
    game: "Outer Wilds",
  });
  const parsed = parseAppLocation(url.split("?")[0], `?${url.split("?")[1]}`);
  assert.equal(parsed.route.view, "library");
  assert.equal(parsed.route.facet, "abandoned");
  assert.equal(parsed.route.query, "a & b");
  assert.equal(parsed.route.sort, "title-desc");
  assert.equal(parsed.route.game, "Outer Wilds");
});

test("Now and Stats URLs stay canonical", () => {
  const now = parseAppLocation("/now", "?q=ignored").route;
  assert.equal(now.view, "now");
  assert.equal(buildAppUrl(now), "/");
  const stats = parseAppLocation("/stats", "?game=ignored").route;
  assert.equal(stats.view, "stats");
  assert.equal(stats.query, "");
  assert.equal(stats.game, null);
  assert.equal(buildAppUrl(stats), "/stats");
});
