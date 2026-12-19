import { useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GameData, OptionsCatalog } from "../shared/types";
import {
  availableYears,
  backlogStats,
  completionPace,
  overviewStats,
  platformBreakdown,
  rankRatingComparison,
  ratingStats,
  sourceBreakdown,
  timeToFinish,
  yearReview,
} from "./stats";

const SERIES_GREEN = "#43845a";
const SERIES_BLUE = "#4e83ba";
const SERIES_AMBER = "#b8792e";

const TOOLTIP_STYLE: CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  color: "var(--ink)",
  fontSize: 12,
};
const TICK = { fill: "var(--muted)", fontSize: 12 };
const AXIS_LINE = { stroke: "var(--line)" };

const SECTIONS = [
  { id: "stats-overview", label: "At a glance" },
  { id: "stats-pace", label: "Pace" },
  { id: "stats-year", label: "Year review" },
  { id: "stats-platforms", label: "Platforms" },
  { id: "stats-ratings", label: "Ratings" },
  { id: "stats-comparison", label: "Rank vs rating" },
  { id: "stats-finish", label: "Time to finish" },
  { id: "stats-backlog", label: "Backlog" },
];

interface StatsViewProps {
  records: GameData;
  options: OptionsCatalog;
}

function formatPercent(part: number, total: number): string {
  if (total === 0) {
    return "0%";
  }
  return `${Math.round((part / total) * 100)}%`;
}

function formatDays(days: number): string {
  if (days === 0) {
    return "Same day";
  }
  return `${days.toLocaleString("en-NZ")} ${days === 1 ? "day" : "days"}`;
}

function formatAverage(average: number | null): string {
  return average === null ? "None" : average.toFixed(1);
}

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

function defaultReviewYear(years: number[]): number {
  const current = new Date().getFullYear();
  return years.includes(current) ? current : (years[0] ?? current);
}

function scrollToSection(id: string) {
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  document.getElementById(id)?.scrollIntoView({
    behavior: reducedMotion ? "auto" : "smooth",
    block: "start",
  });
}

function Card({
  id,
  kicker,
  title,
  note,
  action,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="stats-card" id={id}>
      <header className="stats-card-header">
        <div>
          <span className="stats-kicker">{kicker}</span>
          <h2 id={`${id}-title`}>{title}</h2>
          {note && <p className="stats-note">{note}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Kpi({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail?: string;
}) {
  return (
    <div className="stats-kpi">
      <strong>{value}</strong>
      <span>{label}</span>
      {detail && <small>{detail}</small>}
    </div>
  );
}

function ChartFigure({
  summary,
  height,
  children,
}: {
  summary: string;
  height: number;
  children: ReactNode;
}) {
  return (
    <figure className="stats-figure">
      <div aria-hidden="true" className="stats-chart" style={{ height }}>
        {children}
      </div>
      <figcaption className="stats-summary">{summary}</figcaption>
    </figure>
  );
}

function HorizontalBars({
  data,
  name,
  color,
  summary,
}: {
  data: { label: string; value: number }[];
  name: string;
  color: string;
  summary: string;
}) {
  const height = Math.max(120, data.length * 34 + 30);
  return (
    <ChartFigure height={height} summary={summary}>
      <ResponsiveContainer height="100%" width="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 28, bottom: 4, left: 8 }}
        >
          <CartesianGrid
            horizontal={false}
            stroke="var(--line)"
            strokeDasharray="3 3"
          />
          <XAxis
            allowDecimals={false}
            axisLine={AXIS_LINE}
            tick={TICK}
            tickLine={false}
            type="number"
          />
          <YAxis
            axisLine={false}
            dataKey="label"
            tick={TICK}
            tickLine={false}
            type="category"
            width={104}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: "var(--surface-quiet)" }}
          />
          <Bar
            dataKey="value"
            fill={color}
            isAnimationActive={false}
            maxBarSize={20}
            name={name}
            radius={[0, 4, 4, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartFigure>
  );
}

export function StatsView({ records, options }: StatsViewProps) {
  const games = records.titles;
  const overview = useMemo(() => overviewStats(games), [games]);
  const pace = useMemo(() => completionPace(games), [games]);
  const years = useMemo(() => availableYears(games), [games]);
  const [selectedYear, setSelectedYear] = useState(() =>
    defaultReviewYear(years),
  );
  const reviewYear = years.includes(selectedYear)
    ? selectedYear
    : (years[0] ?? selectedYear);
  const review = useMemo(
    () => yearReview(games, options, reviewYear),
    [games, options, reviewYear],
  );
  const platforms = useMemo(
    () => platformBreakdown(games, options),
    [games, options],
  );
  const sources = useMemo(
    () => sourceBreakdown(games, options),
    [games, options],
  );
  const ratings = useMemo(() => ratingStats(games, options), [games, options]);
  const comparison = useMemo(() => rankRatingComparison(records), [records]);
  const finish = useMemo(() => timeToFinish(games), [games]);
  const backlog = useMemo(() => backlogStats(records), [records]);
  const currentYear = new Date().getFullYear();

  const platformRuns = platforms
    .filter((row) => row.runs > 0)
    .map((row) => ({ label: row.label, value: row.runs }));
  const sourceRuns = sources
    .filter((row) => row.runs > 0)
    .map((row) => ({ label: row.label, value: row.runs }));
  const ratedHistogram = ratings.histogram.map((bucket) => ({
    label: String(bucket.rating),
    value: bucket.count,
  }));
  const peakRating = [...ratings.histogram].sort(
    (left, right) => right.count - left.count || left.rating - right.rating,
  )[0];
  const topRating =
    peakRating !== undefined && peakRating.count > 0 ? peakRating : null;
  const finishPeakBucket = [...finish.buckets].sort(
    (left, right) => right.count - left.count,
  )[0];
  const backlogDeep =
    backlog.bands.find((band) => band.label === "101+")?.count ?? 0;

  const coveredTitles = overview.playedTitles + overview.backlogOnlyTitles;
  const playedShare = formatPercent(overview.playedTitles, coveredTitles);
  const backlogShare = formatPercent(overview.backlogOnlyTitles, coveredTitles);

  return (
    <div className="stats-shell">
      <nav aria-label="Statistics sections" className="stats-nav">
        {SECTIONS.map((section) => (
          <button
            key={section.id}
            onClick={() => scrollToSection(section.id)}
            type="button"
          >
            {section.label}
          </button>
        ))}
      </nav>

      <Card
        id="stats-overview"
        kicker="All time"
        note={
          overview.bothBacklogAndPlayed > 0
            ? `${overview.bothBacklogAndPlayed} ${
                overview.bothBacklogAndPlayed === 1 ? "title is" : "titles are"
              } both on the backlog and in a playthrough, so they count as played.`
            : undefined
        }
        title="At a glance"
      >
        <div className="stats-kpis">
          <Kpi label="Titles" value={overview.titles} />
          <Kpi
            detail={`${formatPercent(overview.playedTitles, overview.titles)} of titles`}
            label="Played"
            value={overview.playedTitles}
          />
          <Kpi
            detail={`${formatPercent(overview.completedTitles, overview.titles)} of titles`}
            label="Completed"
            value={overview.completedTitles}
          />
          <Kpi label="In progress" value={overview.inProgressTitles} />
          <Kpi label="Abandoned" value={overview.abandonedTitles} />
          <Kpi label="Backlog" value={overview.backlogTitles} />
          <Kpi
            detail={`over ${overview.playedTitles} titles`}
            label="Runs"
            value={overview.runs}
          />
          <Kpi
            detail={`${overview.completedRuns} completed, ${overview.abandonedRuns} dropped`}
            label="Abandonment"
            value={
              overview.abandonmentRate === null
                ? "None"
                : `${Math.round(overview.abandonmentRate * 100)}%`
            }
          />
        </div>
        <div
          aria-label={`${overview.playedTitles} of ${coveredTitles} titles played, ${overview.backlogOnlyTitles} backlog only`}
          className="stats-coverage"
          role="img"
        >
          <span
            className="stats-coverage-played"
            style={{ width: playedShare }}
          />
          <span
            className="stats-coverage-backlog"
            style={{ width: backlogShare }}
          />
        </div>
        <p className="stats-legend">
          <span className="stats-legend-played">
            Played {overview.playedTitles} ({playedShare})
          </span>
          <span className="stats-legend-backlog">
            Backlog only {overview.backlogOnlyTitles} ({backlogShare})
          </span>
        </p>
      </Card>

      <Card
        id="stats-pace"
        kicker="Over time"
        note={
          pace.undated > 0
            ? `${pace.undated} completed ${
                pace.undated === 1 ? "run has" : "runs have"
              } no completion date and are left out. Backlog growth is not shown because backlog entries carry no dates.`
            : "Backlog growth is not shown because backlog entries carry no dates."
        }
        title="Completion pace"
      >
        <ChartFigure
          height={260}
          summary={
            pace.busiest
              ? `${pace.busiest.year} was the busiest year with ${pace.busiest.count} ${
                  pace.busiest.count === 1 ? "completion" : "completions"
                }, across ${pace.dated} dated completions.`
              : "No dated completions yet."
          }
        >
          <ResponsiveContainer height="100%" width="100%">
            <BarChart
              data={pace.years}
              margin={{ top: 8, right: 8, bottom: 4, left: 0 }}
            >
              <CartesianGrid
                stroke="var(--line)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                axisLine={AXIS_LINE}
                dataKey="year"
                interval={0}
                tick={{ ...TICK, fontSize: 11 }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tick={TICK}
                tickLine={false}
                width={28}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                cursor={{ fill: "var(--surface-quiet)" }}
              />
              <Bar
                dataKey="count"
                fill={SERIES_GREEN}
                isAnimationActive={false}
                maxBarSize={40}
                name="Completed"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartFigure>
        {pace.busiest && pace.busiest.year === currentYear && (
          <p className="stats-note">{currentYear} is still in progress.</p>
        )}
      </Card>

      <Card
        action={
          years.length > 0 ? (
            <label className="stats-year-control">
              <span>Year</span>
              <select
                aria-label="Year in review"
                onChange={(event) =>
                  setSelectedYear(Number(event.target.value))
                }
                value={reviewYear}
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                    {year === currentYear ? " so far" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : undefined
        }
        id="stats-year"
        kicker="Snapshot"
        note={
          review.undatedAbandonments > 0
            ? `${review.undatedAbandonments} abandoned ${
                review.undatedAbandonments === 1 ? "run has" : "runs have"
              } no date and cannot be placed in a year.`
            : undefined
        }
        title="Year in review"
      >
        <div className="stats-kpis">
          <Kpi label="Completed" value={review.completions} />
          <Kpi label="Abandoned" value={review.abandonments} />
          <Kpi
            detail={`${review.ratedCompletions} of ${review.completions} rated`}
            label="Average rating"
            value={formatAverage(review.averageRating)}
          />
          <Kpi
            detail="most completions"
            label="Busiest platform"
            value={review.busiestPlatform?.label ?? "None"}
          />
        </div>
      </Card>

      <Card
        id="stats-platforms"
        kicker="Collection"
        note="Runs count every playthrough. Titles count each game once, whether it appears in a playthrough or on the backlog."
        title="Platforms and sources"
      >
        <div className="stats-split">
          <div>
            <h3>Runs by platform</h3>
            {platformRuns.length > 0 ? (
              <HorizontalBars
                color={SERIES_GREEN}
                data={platformRuns}
                name="Runs"
                summary={`${platformRuns[0].label} leads with ${platformRuns[0].value} ${
                  platformRuns[0].value === 1 ? "run" : "runs"
                }.`}
              />
            ) : (
              <p className="stats-empty">No playthroughs recorded.</p>
            )}
          </div>
          <div>
            <h3>Runs by source</h3>
            {sourceRuns.length > 0 ? (
              <HorizontalBars
                color={SERIES_BLUE}
                data={sourceRuns}
                name="Runs"
                summary={`${sourceRuns[0].label} leads with ${sourceRuns[0].value} ${
                  sourceRuns[0].value === 1 ? "run" : "runs"
                }.`}
              />
            ) : (
              <p className="stats-empty">No playthroughs recorded.</p>
            )}
          </div>
        </div>
        <div className="stats-split stats-tables">
          <div>
            <h3>Platforms in detail</h3>
            <table className="stats-table">
              <caption className="visually-hidden">Platforms in detail</caption>
              <thead>
                <tr>
                  <th scope="col">Platform</th>
                  <th scope="col">Runs</th>
                  <th scope="col">Backlog</th>
                  <th scope="col">Titles</th>
                </tr>
              </thead>
              <tbody>
                {platforms.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td>{row.runs}</td>
                    <td>{row.backlog}</td>
                    <td>{row.titles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3>Sources in detail</h3>
            <table className="stats-table">
              <caption className="visually-hidden">Sources in detail</caption>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Runs</th>
                  <th scope="col">Backlog</th>
                  <th scope="col">Titles</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td>{row.runs}</td>
                    <td>{row.backlog}</td>
                    <td>{row.titles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card
        id="stats-ratings"
        kicker="Scores"
        note={`${Math.max(
          0,
          ratings.completedTitles - ratings.ratedTitles,
        )} of ${
          ratings.completedTitles
        } completed titles are unrated. A title rated on more than one platform counts once per platform in the table.`}
        title="Ratings"
      >
        <div className="stats-kpis">
          <Kpi
            detail={`${ratings.ratedTitles} of ${ratings.completedTitles}`}
            label="Rated titles"
            value={ratings.ratedTitles}
          />
          <Kpi
            detail={`${formatPercent(ratings.ratedTitles, ratings.completedTitles)} coverage`}
            label="Average"
            value={formatAverage(ratings.average)}
          />
          <Kpi
            detail={topRating ? `${topRating.count} titles` : "no ratings"}
            label="Most common"
            value={topRating ? topRating.rating : "None"}
          />
        </div>
        <ChartFigure
          height={220}
          summary={
            topRating && topRating.count > 0
              ? `${topRating.count} titles scored ${topRating.rating}, the most common rating.`
              : "No titles are rated yet."
          }
        >
          <ResponsiveContainer height="100%" width="100%">
            <BarChart
              data={ratedHistogram}
              margin={{ top: 8, right: 8, bottom: 4, left: 0 }}
            >
              <CartesianGrid
                stroke="var(--line)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                axisLine={AXIS_LINE}
                dataKey="label"
                interval={0}
                tick={TICK}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tick={TICK}
                tickLine={false}
                width={28}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                cursor={{ fill: "var(--surface-quiet)" }}
              />
              <Bar
                dataKey="value"
                fill={SERIES_GREEN}
                isAnimationActive={false}
                maxBarSize={34}
                name="Titles"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartFigure>
        <table className="stats-table">
          <caption className="visually-hidden">
            Average rating by platform
          </caption>
          <thead>
            <tr>
              <th scope="col">Platform</th>
              <th scope="col">Average</th>
              <th scope="col">Rated titles</th>
            </tr>
          </thead>
          <tbody>
            {ratings.byPlatform.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td>{row.average.toFixed(1)}</td>
                <td>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card
        id="stats-comparison"
        kicker="Taste check"
        note="Ranked ties and rating ties break by the other list, then by name."
        title="Rank versus rating"
      >
        <table className="stats-table stats-comparison">
          <caption className="visually-hidden">
            Top ten by completed rank and top ten by rating
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Ranked</th>
              <th scope="col">Rated</th>
            </tr>
          </thead>
          <tbody>
            {comparison.rows.map((row) => (
              <tr key={row.position}>
                <td>{row.position}</td>
                <td className="stats-name">
                  {row.ranked ? (
                    <>
                      {row.ranked.name}
                      {row.ranked.shared &&
                        row.rated?.name !== row.ranked.name && (
                          <span className="stats-tag">both</span>
                        )}
                    </>
                  ) : (
                    "None"
                  )}
                </td>
                <td className="stats-name">
                  {row.rated ? (
                    <>
                      {row.rated.name}
                      {row.rated.shared &&
                        row.ranked?.name !== row.rated.name && (
                          <span className="stats-tag">both</span>
                        )}
                    </>
                  ) : (
                    "None"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="stats-summary">
          {comparison.sharedCount} of the 10 ranked titles also appear in the 10
          highest rated.
        </p>
      </Card>

      <Card
        id="stats-finish"
        kicker="Start to finish"
        note={`Only ${finish.sample} of ${finish.completedRuns} completed runs have exact start and end dates. ${finish.partialDates} use a year-only or range date and ${finish.missingCompletionDates} have no completion date${
          finish.missingBoth > 0
            ? `, and ${finish.missingBoth} of those also lack a start date`
            : ""
        }.`}
        title="Time to finish"
      >
        <div className="stats-kpis">
          <Kpi
            detail={`across ${finish.sample} ${plural(finish.sample, "run", "runs")}`}
            label="Median"
            value={
              finish.medianDays === null
                ? "None"
                : formatDays(finish.medianDays)
            }
          />
          <Kpi
            detail={finish.fastest?.name}
            label="Quickest"
            value={finish.fastest ? formatDays(finish.fastest.days) : "None"}
          />
          <Kpi
            detail={finish.slowest?.name}
            label="Longest"
            value={finish.slowest ? formatDays(finish.slowest.days) : "None"}
          />
        </div>
        {finish.conflicts.length > 0 && (
          <p className="stats-note">
            {finish.conflicts.length} runs start after they finish and are
            excluded:{" "}
            {finish.conflicts.map((conflict) => conflict.name).join(", ")}.
          </p>
        )}
        <HorizontalBars
          color={SERIES_AMBER}
          data={finish.buckets.map((bucket) => ({
            label: bucket.label,
            value: bucket.count,
          }))}
          name="Runs"
          summary={
            finish.sample === 0
              ? "No day-precise runs yet."
              : `Most day-precise runs take ${(
                  finishPeakBucket?.label ?? "unknown"
                ).toLowerCase()}.`
          }
        />
      </Card>

      <Card
        id="stats-backlog"
        kicker="Queue"
        note="Backlog entries carry no dates, so waiting time and age cannot be shown."
        title="Backlog"
      >
        <div className="stats-kpis">
          <Kpi label="Waiting" value={backlog.total} />
          <Kpi
            detail={`${formatPercent(backlog.withNotes, backlog.total)} of the queue`}
            label="With notes"
            value={backlog.withNotes}
          />
          <Kpi
            detail="also have a playthrough"
            label="Played already"
            value={backlog.alsoPlayed}
          />
        </div>
        <HorizontalBars
          color={SERIES_BLUE}
          data={backlog.bands.map((band) => ({
            label: band.label,
            value: band.count,
          }))}
          name="Titles"
          summary={
            backlog.total === 0
              ? "The backlog is empty."
              : `${backlog.total} titles are waiting; ${backlogDeep} sit beyond rank 100.`
          }
        />
      </Card>
    </div>
  );
}
