import type {
  Game,
  GameData,
  InProgressPlaythrough,
  OptionsCatalog,
} from "../shared/types";
import type { LibraryFacet } from "./library-facets";
import { compactDateLabel, dateOrder, ratingStyle } from "./library-utils";

interface NowViewProps {
  records: GameData;
  options: OptionsCatalog;
  backlogTitles: Game[];
  completedTitles: Game[];
  onOpenGame: (name: string, facet: LibraryFacet) => void;
  onOpenFacet: (facet: LibraryFacet) => void;
}

interface PlayingEntry {
  game: Game;
  playthrough: InProgressPlaythrough;
}

function SectionButton({
  children,
  disabled,
  onClick,
}: {
  children: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="nx-section-button"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children}
      <svg
        aria-hidden="true"
        className="nx-section-button-icon"
        focusable="false"
        viewBox="0 0 12 12"
      >
        <path d="M2.5 6h6M6.5 3.5L9 6 6.5 8.5" />
      </svg>
    </button>
  );
}

function platformLabels(keys: string[], options: OptionsCatalog): string[] {
  return keys.map(
    (key) =>
      options.platforms.find((entry) => entry.id === key)?.label ??
      "Unknown platform",
  );
}

export function NowView({
  records,
  options,
  backlogTitles,
  completedTitles,
  onOpenGame,
  onOpenFacet,
}: NowViewProps) {
  const playing: PlayingEntry[] = records.titles
    .map((game) => {
      const playthrough = game.playthroughs.find(
        (run): run is InProgressPlaythrough => run.status === "in_progress",
      );
      return playthrough ? { game, playthrough } : null;
    })
    .filter((entry): entry is PlayingEntry => entry !== null)
    .sort(
      (left, right) =>
        (dateOrder(left.playthrough.started) ?? Infinity) -
        (dateOrder(right.playthrough.started) ?? Infinity),
    );
  const abandonedCount = records.titles.filter((game) =>
    game.playthroughs.some((run) => run.status === "abandoned"),
  ).length;
  const upNext = backlogTitles.slice(0, 10);
  const completedRanks = new Map(
    completedTitles.map((game, index) => [game.name, index + 1]),
  );
  const recentlyFinished = records.titles
    .map((game) => {
      const completedRuns = game.playthroughs.filter(
        (run) => run.status === "completed",
      );
      if (completedRuns.length === 0) {
        return null;
      }
      const latest = [...completedRuns].sort(
        (left, right) =>
          (dateOrder(right.completed, "end") ?? -Infinity) -
          (dateOrder(left.completed, "end") ?? -Infinity),
      )[0];
      return {
        game,
        latest,
        completed: latest?.completed,
        rank: completedRanks.get(game.name),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort(
      (left, right) =>
        (dateOrder(right.completed, "end") ?? -Infinity) -
        (dateOrder(left.completed, "end") ?? -Infinity),
    )
    .slice(0, 10);

  return (
    <div className="nx-page nx-now-page">
      <header className="nx-page-head">
        <div>
          <h1>Now</h1>
          <p className="nx-page-sub">
            {playing.length > 0
              ? `${playing.length} ${playing.length === 1 ? "game" : "games"} on the go. The next ten are lined up.`
              : "Nothing in progress. The next ten are lined up."}
          </p>
        </div>
        <div aria-label="Library totals" className="nx-counts">
          <span>
            <b>{playing.length}</b> playing
          </span>
          <span>
            <b>{backlogTitles.length}</b> backlog
          </span>
          <span>
            <b>{completedTitles.length}</b> finished
          </span>
          <span>
            <b>{abandonedCount}</b> abandoned
          </span>
        </div>
      </header>

      <section aria-labelledby="nx-playing-title">
        <div className="nx-section-head">
          <h2 id="nx-playing-title">Playing now</h2>
          <SectionButton
            disabled={playing.length === 0}
            onClick={() => onOpenFacet("in_progress")}
          >
            All playing
          </SectionButton>
        </div>
        {playing.length > 0 ? (
          <div className="nx-now-grid">
            {playing.map(({ game, playthrough }) => {
              const platforms = platformLabels(
                playthrough.platformIds,
                options,
              );
              const started = compactDateLabel(playthrough.started, {
                includeYear: true,
              });
              return (
                <article className="nx-now-card" key={game.name}>
                  <div className="nx-now-card-top">
                    <div>
                      <h3>{game.name}</h3>
                      <p className="nx-status-line">
                        <span className="nx-status-dot is-in-progress" />
                        In progress
                      </p>
                    </div>
                    {platforms.length > 0 && (
                      <div className="nx-tag-row">
                        {platforms.map((platform) => (
                          <span className="nx-tag is-platform" key={platform}>
                            {platform}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {playthrough.note && (
                    <p className="nx-now-note">{playthrough.note}</p>
                  )}
                  <div className="nx-now-card-foot">
                    <span className="nx-muted">
                      {started ? `Started ${started}` : "No start date"}
                    </span>
                    <svg
                      aria-hidden="true"
                      className="nx-now-card-arrow"
                      focusable="false"
                      viewBox="0 0 12 12"
                    >
                      <path d="M2.5 6h6M6.5 3.5 9 6 6.5 8.5" />
                    </svg>
                  </div>
                  <button
                    className="nx-now-card-link"
                    onClick={() => onOpenGame(game.name, "in_progress")}
                    type="button"
                  >
                    <span className="visually-hidden">Open {game.name}</span>
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="nx-empty">
            <h3>Nothing in progress</h3>
            <p>Start a game from your backlog when you are ready.</p>
          </div>
        )}
      </section>

      <div className="nx-now-columns">
        <section aria-labelledby="nx-up-next-title">
          <div className="nx-section-head">
            <h2 id="nx-up-next-title">Up next</h2>
            <SectionButton
              disabled={backlogTitles.length === 0}
              onClick={() => onOpenFacet("backlog")}
            >
              All backlog
            </SectionButton>
          </div>
          {upNext.length > 0 ? (
            <div className="nx-list">
              {upNext.map((game, index) => (
                <div className="nx-row" key={game.name}>
                  <span className="nx-rank-static">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <button
                    className="nx-row-main"
                    onClick={() => onOpenGame(game.name, "backlog")}
                    type="button"
                  >
                    <span className="nx-row-title">{game.name}</span>
                    <span className="nx-row-meta">
                      {game.backlog
                        ? platformLabels(
                            game.backlog.platformIds,
                            options,
                          ).join(", ")
                        : "Backlog"}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="nx-empty">
              <h3>Your backlog is empty</h3>
              <p>Add a game you own and want to play.</p>
            </div>
          )}
        </section>

        <section aria-labelledby="nx-recent-title">
          <div className="nx-section-head">
            <h2 id="nx-recent-title">Recently finished</h2>
            <SectionButton
              disabled={recentlyFinished.length === 0}
              onClick={() => onOpenFacet("completed")}
            >
              All finished
            </SectionButton>
          </div>
          {recentlyFinished.length > 0 ? (
            <div className="nx-list">
              {recentlyFinished.map(({ game, latest, completed, rank }) => (
                <div className="nx-row" key={game.name}>
                  <span aria-hidden="true" className="nx-rank-static">
                    <span className="nx-status-dot is-completed" />
                  </span>
                  <button
                    className="nx-row-main"
                    onClick={() => onOpenGame(game.name, "completed")}
                    type="button"
                  >
                    <span className="nx-row-title">{game.name}</span>
                    <span className="nx-row-meta">
                      {latest?.platformIds
                        .map(
                          (key) =>
                            options.platforms.find((entry) => entry.id === key)
                              ?.label ?? "Unknown platform",
                        )
                        .join(", ") || "Completed"}
                      {rank !== undefined ? ` · Completed #${rank}` : ""}
                      {completed
                        ? ` · Finished ${compactDateLabel(completed, { includeYear: true })}`
                        : ""}
                    </span>
                  </button>
                  {game.rating !== undefined && (
                    <span
                      aria-label={`Rating ${game.rating} out of 10`}
                      className="nx-rating"
                      style={ratingStyle(game.rating)}
                    >
                      {game.rating}
                      <span>/10</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="nx-empty">
              <h3>No completed games yet</h3>
              <p>Finish a game and it will appear here.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
