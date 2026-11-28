import { useState, type Dispatch, type SetStateAction } from "react";
import type { Game, GameStatus, OptionsCatalog } from "../shared/types";
import { BacklogCard, GameCard } from "./GameCards";
import type { DragData, GameLocation, LibraryCategory } from "./library-types";

interface LibrarySectionsProps {
  activeCategory: LibraryCategory;
  dragOverSection: string | null;
  setDragOverSection: Dispatch<SetStateAction<string | null>>;
  inProgress: GameLocation[];
  completed: GameLocation[];
  abandoned: GameLocation[];
  backlog: Game[];
  completedTitles: Game[];
  backlogTitles: Game[];
  hasActiveFilters: boolean;
  options: OptionsCatalog;
  onAddPlaythrough: (game: Game) => void;
  onStartPlaythrough: (game: Game) => void;
  deletePlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    runNumber: number,
  ) => void;
  handleDropToSection: (
    dragData: DragData,
    targetSection: GameStatus | "backlog",
    targetRank?: number,
  ) => void;
  openEditPlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
  ) => void;
  openEditTitle: (game: Game) => void;
  reorderCompleted: (source: number, target: number) => void;
  reorderBacklog: (source: number, target: number) => void;
  removeBacklogTitle: (game: Game) => void;
}

export function LibrarySections({
  activeCategory,
  dragOverSection,
  setDragOverSection,
  inProgress,
  completed,
  abandoned,
  backlog,
  completedTitles,
  backlogTitles,
  hasActiveFilters,
  options,
  onAddPlaythrough,
  onStartPlaythrough,
  deletePlaythrough,
  handleDropToSection,
  openEditPlaythrough,
  openEditTitle,
  reorderCompleted,
  reorderBacklog,
  removeBacklogTitle,
}: LibrarySectionsProps) {
  const [settledSection, setSettledSection] = useState<LibraryCategory | null>(
    null,
  );

  return (
    <div className="library-columns" data-active-category={activeCategory}>
      <div className="library-left-column">
        <div className="progress-abandoned-column">
          <section
            aria-labelledby="in-progress-title"
            className={`library-section in-progress-section ${
              dragOverSection === "in_progress" ? "section-drag-over" : ""
            } ${
              settledSection === "in_progress" ? "section-drop-settling" : ""
            }`}
            data-category="in_progress"
            onDragEnter={(event) => {
              event.preventDefault();
              setDragOverSection("in_progress");
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                setDragOverSection((current) =>
                  current === "in_progress" ? null : current,
                );
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragOverSection(null);
              let payload: DragData | null = null;
              try {
                const raw = event.dataTransfer.getData("application/json");
                if (raw) payload = JSON.parse(raw);
              } catch {}
              if (payload && payload.sourceStatus !== "in_progress") {
                handleDropToSection(payload, "in_progress");
                setSettledSection("in_progress");
              }
            }}
            onAnimationEnd={(event) => {
              if (
                event.target === event.currentTarget &&
                event.animationName === "section-drop-settle"
              ) {
                setSettledSection(null);
              }
            }}
          >
            <div className="section-heading">
              <div>
                <h2 id="in-progress-title">
                  <span
                    aria-hidden="true"
                    className="section-status-dot status-in-progress"
                  />
                  In progress{" "}
                  <span className="section-count status-in-progress">
                    {inProgress.length}
                  </span>
                </h2>
              </div>
              <span className="rank-order-label">Oldest start first</span>
            </div>
            {inProgress.length > 0 ? (
              <div className="game-list">
                {inProgress.map((location) => (
                  <GameCard
                    filtersActive={hasActiveFilters}
                    key={`in_progress-${location.game.name}`}
                    listLength={inProgress.length}
                    location={location}
                    onAddPlaythrough={onAddPlaythrough}
                    onDeletePlaythrough={deletePlaythrough}
                    onDropToSection={handleDropToSection}
                    onEditPlaythrough={openEditPlaythrough}
                    onEditTitle={openEditTitle}
                    onReorder={reorderCompleted}
                    options={options}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h3>
                  {hasActiveFilters ? "No matches here" : "Nothing in progress"}
                </h3>
                <p>
                  {hasActiveFilters
                    ? "Try another filter or search."
                    : "Add a game when you start playing."}
                </p>
              </div>
            )}
          </section>

          <section
            aria-labelledby="abandoned-title"
            className={`library-section abandoned-section ${
              dragOverSection === "abandoned" ? "section-drag-over" : ""
            } ${settledSection === "abandoned" ? "section-drop-settling" : ""}`}
            data-category="abandoned"
            onDragEnter={(event) => {
              event.preventDefault();
              setDragOverSection("abandoned");
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                setDragOverSection((current) =>
                  current === "abandoned" ? null : current,
                );
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragOverSection(null);
              let payload: DragData | null = null;
              try {
                const raw = event.dataTransfer.getData("application/json");
                if (raw) payload = JSON.parse(raw);
              } catch {}
              if (payload && payload.sourceStatus !== "abandoned") {
                handleDropToSection(payload, "abandoned");
                setSettledSection("abandoned");
              }
            }}
            onAnimationEnd={(event) => {
              if (
                event.target === event.currentTarget &&
                event.animationName === "section-drop-settle"
              ) {
                setSettledSection(null);
              }
            }}
          >
            <div className="section-heading">
              <div>
                <h2 id="abandoned-title">
                  <span
                    aria-hidden="true"
                    className="section-status-dot status-abandoned"
                  />
                  Abandoned{" "}
                  <span className="section-count status-abandoned">
                    {abandoned.length}
                  </span>
                </h2>
              </div>
              <span className="rank-order-label">
                Most recently played first
              </span>
            </div>
            {abandoned.length > 0 ? (
              <div className="game-list">
                {abandoned.map((location) => (
                  <GameCard
                    filtersActive={hasActiveFilters}
                    key={`abandoned-${location.game.name}`}
                    listLength={abandoned.length}
                    location={location}
                    onAddPlaythrough={onAddPlaythrough}
                    onDeletePlaythrough={deletePlaythrough}
                    onDropToSection={handleDropToSection}
                    onEditPlaythrough={openEditPlaythrough}
                    onEditTitle={openEditTitle}
                    onReorder={reorderCompleted}
                    options={options}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h3>
                  {hasActiveFilters ? "No matches here" : "Nothing abandoned"}
                </h3>
                <p>
                  {hasActiveFilters
                    ? "Try another filter or search."
                    : "Games you stop playing can be recorded here."}
                </p>
              </div>
            )}
          </section>
        </div>

        <section
          aria-labelledby="backlog-title"
          className={`library-section backlog-section ${
            dragOverSection === "backlog" ? "section-drag-over" : ""
          } ${settledSection === "backlog" ? "section-drop-settling" : ""}`}
          data-category="backlog"
          onDragEnter={(event) => {
            event.preventDefault();
            setDragOverSection("backlog");
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setDragOverSection((current) =>
                current === "backlog" ? null : current,
              );
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragOverSection(null);
            let payload: DragData | null = null;
            try {
              const raw = event.dataTransfer.getData("application/json");
              if (raw) payload = JSON.parse(raw);
            } catch {}
            if (payload && payload.sourceStatus !== "backlog") {
              handleDropToSection(payload, "backlog");
              setSettledSection("backlog");
            }
          }}
          onAnimationEnd={(event) => {
            if (
              event.target === event.currentTarget &&
              event.animationName === "section-drop-settle"
            ) {
              setSettledSection(null);
            }
          }}
        >
          <div className="section-heading">
            <div>
              <h2 id="backlog-title">
                <span
                  aria-hidden="true"
                  className="section-status-dot status-backlog"
                />
                Backlog{" "}
                <span className="section-count status-backlog">
                  {backlog.length}
                </span>
              </h2>
            </div>
            <span className="rank-order-label">Ranked next to play</span>
          </div>
          {hasActiveFilters && backlog.length > 0 && (
            <p className="ranking-hint">
              Clear search or filters to change the backlog order.
            </p>
          )}
          {backlog.length > 0 ? (
            <div className="game-list ranked-list">
              {backlog.map((game) => (
                <BacklogCard
                  filtersActive={hasActiveFilters}
                  game={game}
                  key={`backlog-${game.name}`}
                  listLength={backlogTitles.length}
                  onDropToSection={handleDropToSection}
                  onEditTitle={openEditTitle}
                  onRemove={removeBacklogTitle}
                  onReorder={reorderBacklog}
                  onStartPlaythrough={onStartPlaythrough}
                  options={options}
                  rank={backlogTitles.findIndex(
                    (title) => title.name === game.name,
                  )}
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>
                {hasActiveFilters ? "No matches here" : "Your backlog is empty"}
              </h3>
              <p>
                {hasActiveFilters
                  ? "Try another filter or search."
                  : "Add a game you own and want to play."}
              </p>
            </div>
          )}
        </section>
      </div>

      <section
        aria-labelledby="completed-title"
        className={`library-section completed-section ${
          dragOverSection === "completed" ? "section-drag-over" : ""
        } ${settledSection === "completed" ? "section-drop-settling" : ""}`}
        data-category="completed"
        onDragEnter={(event) => {
          event.preventDefault();
          setDragOverSection("completed");
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setDragOverSection((current) =>
              current === "completed" ? null : current,
            );
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragOverSection(null);
          let payload: DragData | null = null;
          try {
            const raw = event.dataTransfer.getData("application/json");
            if (raw) payload = JSON.parse(raw);
          } catch {}
          if (payload && payload.sourceStatus !== "completed") {
            handleDropToSection(payload, "completed");
            setSettledSection("completed");
          }
        }}
        onAnimationEnd={(event) => {
          if (
            event.target === event.currentTarget &&
            event.animationName === "section-drop-settle"
          ) {
            setSettledSection(null);
          }
        }}
      >
        <div className="section-heading">
          <div>
            <h2 id="completed-title">
              <span
                aria-hidden="true"
                className="section-status-dot status-completed"
              />
              Completed{" "}
              <span className="section-count status-completed">
                {completed.length}
              </span>
            </h2>
          </div>
          <span className="rank-order-label">
            Click a rank or drag to reorder
          </span>
        </div>
        {hasActiveFilters && completed.length > 0 && (
          <p className="ranking-hint">
            Clear search or filters to edit ranks or drag to reorder.
          </p>
        )}
        {completed.length > 0 ? (
          <div className="game-list ranked-list">
            {completed.map((location) => (
              <GameCard
                filtersActive={hasActiveFilters}
                key={`completed-${location.game.name}`}
                listLength={completedTitles.length}
                location={location}
                onAddPlaythrough={onAddPlaythrough}
                onDeletePlaythrough={deletePlaythrough}
                onDropToSection={handleDropToSection}
                onEditPlaythrough={openEditPlaythrough}
                onEditTitle={openEditTitle}
                onReorder={reorderCompleted}
                options={options}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>
              {hasActiveFilters
                ? "No matches here"
                : "Your ranking starts here"}
            </h3>
            <p>
              {hasActiveFilters
                ? "Try another filter or search."
                : "Finished a game? Add it to your completed list."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
