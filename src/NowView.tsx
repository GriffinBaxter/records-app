import type {
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";
import type { LibraryFacet } from "./library-bands";
import { dateLabel, dateOrder, ratingStyle } from "./library-utils";

interface NowViewProps {
  records: GameData;
  options: OptionsCatalog;
  backlogTitles: Game[];
  completedTitles: Game[];
  onOpenGame: (name: string, facet: LibraryFacet) => void;
  onOpenFacet: (facet: LibraryFacet) => void;
  onPickForMe: () => void;
}

interface PlayingEntry {
  game: Game;
  playthrough: Playthrough;
}

function platformLabels(keys: string[], options: OptionsCatalog): string[] {
  return keys.map(
    (key) => options.platforms.find((entry) => entry.key === key)?.label ?? key,
  );
}

export function NowView({
  records,
  options,
  backlogTitles,
  completedTitles,
  onOpenGame,
  onOpenFacet,
  onPickForMe,
}: NowViewProps) {
  const playing: PlayingEntry[] = records.games
    .map((game) => {
      const playthrough = game.playthroughs.find(
        (run) => run.status === "in_progress",
      );
      return playthrough ? { game, playthrough } : null;
    })
    .filter((entry): entry is PlayingEntry => entry !== null)
    .sort(
      (left, right) =>
        (dateOrder(left.playthrough.started) ?? Infinity) -
        (dateOrder(right.playthrough.started) ?? Infinity),
    );
  const abandonedCount = records.games.filter((game) =>
    game.playthroughs.some((run) => run.status === "abandoned"),
  ).length;
  const upNext = backlogTitles.slice(0, 5);
  const completedRanks = new Map(
    completedTitles.map((game, index) => [game.name, index + 1]),
  );
  const recentlyFinished = records.games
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
        completed: latest?.completed,
        completedApproximate: latest?.completedApproximate,
        rank: completedRanks.get(game.name),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort(
      (left, right) =>
        (dateOrder(right.completed, "end") ?? -Infinity) -
        (dateOrder(left.completed, "end") ?? -Infinity),
    )
    .slice(0, 5);

  return (
    <div className="nx-page nx-now-page">
      <header className="nx-page-head">
        <div>
          <h1>Now</h1>
          <p className="nx-page-sub">
            {playing.length > 0
              ? `${playing.length} ${playing.length === 1 ? "game" : "games"} on the go. The next five are lined up.`
              : "Nothing in progress. The next five are lined up."}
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
          <button
            className="nx-text-button"
            onClick={() => onOpenFacet("in_progress")}
            type="button"
            disabled={playing.length === 0}
          >
            All playing
          </button>
        </div>
        {playing.length > 0 ? (
          <div className="nx-now-grid">
            {playing.map(({ game, playthrough }) => {
              const platforms = platformLabels(playthrough.platforms, options);
              const started = dateLabel(
                playthrough.started,
                playthrough.startedApproximate,
              );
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
                  {playthrough.notes && (
                    <p className="nx-now-note">{playthrough.notes}</p>
                  )}
                  <div className="nx-now-card-foot">
                    <span className="nx-muted">
                      {started ? `Started ${started}` : "No start date"}
                    </span>
                    <button
                      className="nx-button is-primary"
                      onClick={() => onOpenGame(game.name, "in_progress")}
                      type="button"
                    >
                      Open
                    </button>
                  </div>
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
            <button
              className="nx-text-button"
              onClick={onPickForMe}
              type="button"
              disabled={backlogTitles.length === 0}
            >
              Pick for me
            </button>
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
                        ? platformLabels(game.backlog.platforms, options).join(
                            ", ",
                          )
                        : "Backlog"}
                    </span>
                  </button>
                  <span className="nx-tag is-backlog">
                    {index === 0 ? "Next" : "Queued"}
                  </span>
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
            <button
              className="nx-text-button"
              onClick={() => onOpenFacet("completed")}
              type="button"
              disabled={recentlyFinished.length === 0}
            >
              All {completedTitles.length}
            </button>
          </div>
          {recentlyFinished.length > 0 ? (
            <div className="nx-list">
              {recentlyFinished.map(
                ({ game, completed, completedApproximate, rank }) => (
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
                        {game.playthroughs
                          .filter((run) => run.status === "completed")
                          .at(-1)
                          ?.platforms.map(
                            (key) =>
                              options.platforms.find(
                                (entry) => entry.key === key,
                              )?.label ?? key,
                          )
                          .join(", ") ?? "Completed"}
                        {rank !== undefined ? ` · Rank ${rank}` : ""}
                        {completed
                          ? ` · Finished ${dateLabel(completed, completedApproximate)}`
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
                ),
              )}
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
