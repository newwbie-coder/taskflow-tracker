import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import {
  AlertCircle,
  Clock3,
  Coffee,
  Minus,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppLayout from "@/components/AppLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type EfficiencyScoreRow = Database["public"]["Tables"]["efficiency_scores"]["Row"];
type RangeKey = "14d" | "30d" | "90d";

const RANGE_DAYS: Record<RangeKey, number> = {
  "14d": 14,
  "30d": 30,
  "90d": 90,
};

function average(values: number[]) {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function formatDurationShort(totalSeconds: number) {
  if (totalSeconds <= 0) return "0m";
  const hours = totalSeconds / 3600;
  if (hours >= 1) return `${Math.round(hours * 10) / 10}h`;
  return `${Math.round(totalSeconds / 60)}m`;
}

function getConfidenceMeta(tasksWithExpected: number) {
  if (tasksWithExpected >= 12) {
    return {
      label: "High confidence",
      description: "Enough scored tasks to trust the trend.",
      value: 100,
      variant: "default" as const,
    };
  }
  if (tasksWithExpected >= 5) {
    return {
      label: "Medium confidence",
      description: "Useful signal, but still based on a modest sample.",
      value: 65,
      variant: "secondary" as const,
    };
  }
  if (tasksWithExpected >= 1) {
    return {
      label: "Low confidence",
      description: "Only a few tasks had expected durations in this period.",
      value: 30,
      variant: "outline" as const,
    };
  }
  return {
    label: "No confidence yet",
    description: "No completed tasks in this period had expected durations.",
    value: 0,
    variant: "outline" as const,
  };
}

function getScoreSummary(score: number | null) {
  if (score === null) {
    return {
      label: "No scored day yet",
      description: "Expected durations are needed before a score can be calculated.",
    };
  }
  if (score >= 120) {
    return {
      label: "Ahead of expected pace",
      description: "You are finishing scored work faster than planned.",
    };
  }
  if (score >= 90) {
    return {
      label: "On target",
      description: "Your completion speed is close to the expected pace.",
    };
  }
  if (score >= 70) {
    return {
      label: "Below target pace",
      description: "You are finishing scored work a bit slower than expected.",
    };
  }
  return {
    label: "Needs review",
    description: "Recent scored work is taking much longer than expected.",
  };
}

function getTrendMeta(currentAverage: number | null, previousAverage: number | null) {
  if (currentAverage === null || previousAverage === null) {
    return {
      label: "Not enough history",
      description: "A trend appears after you have scored data in both windows.",
      delta: null as number | null,
      icon: Minus,
    };
  }

  const delta = Math.round((currentAverage - previousAverage) * 10) / 10;
  if (Math.abs(delta) < 3) {
    return {
      label: "Stable trend",
      description: "Your score is broadly flat versus the previous window.",
      delta,
      icon: Minus,
    };
  }

  if (delta > 0) {
    return {
      label: "Improving",
      description: "Your recent scores are moving upward versus the previous window.",
      delta,
      icon: TrendingUp,
    };
  }

  return {
    label: "Cooling off",
    description: "Your recent scores are lower than the previous window.",
    delta,
    icon: TrendingDown,
  };
}

export default function Scorecard() {
  const { user, profile } = useAuth();
  const [range, setRange] = useState<RangeKey>("30d");

  const { data, isLoading, error } = useQuery({
    queryKey: ["scorecard", user?.id],
    queryFn: async () => {
      const since = format(subDays(new Date(), RANGE_DAYS["90d"] - 1), "yyyy-MM-dd");
      const { data, error } = await supabase
        .from("efficiency_scores")
        .select("*")
        .eq("employee_id", user!.id)
        .gte("date", since)
        .order("date", { ascending: true });

      if (error) throw error;
      return data as EfficiencyScoreRow[];
    },
    enabled: !!user,
  });

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const startDate = format(subDays(new Date(), RANGE_DAYS[range] - 1), "yyyy-MM-dd");
    return data.filter((row) => row.date >= startDate);
  }, [data, range]);

  const scoredRows = filteredRows.filter((row) => row.avg_score !== null);
  const latestRow = filteredRows[filteredRows.length - 1] ?? null;
  const latestScoredRow = [...filteredRows].reverse().find((row) => row.avg_score !== null) ?? null;

  const totalTasksCompleted = filteredRows.reduce((sum, row) => sum + row.tasks_completed, 0);
  const totalTasksWithExpected = filteredRows.reduce((sum, row) => sum + row.tasks_with_expected, 0);
  const totalActiveSeconds = filteredRows.reduce((sum, row) => sum + row.total_active_seconds, 0);
  const totalIdleSeconds = filteredRows.reduce((sum, row) => sum + row.total_idle_seconds, 0);
  const activePlusIdle = totalActiveSeconds + totalIdleSeconds;
  const idleShare = activePlusIdle > 0 ? Math.round((totalIdleSeconds / activePlusIdle) * 100) : 0;

  const currentAverage = average(scoredRows.map((row) => row.avg_score as number));

  const previousWindowRows = useMemo(() => {
    if (!data) return [];
    const currentStart = format(subDays(new Date(), RANGE_DAYS[range] - 1), "yyyy-MM-dd");
    const previousStart = format(subDays(new Date(), RANGE_DAYS[range] * 2 - 1), "yyyy-MM-dd");
    return data.filter((row) => row.date >= previousStart && row.date < currentStart && row.avg_score !== null);
  }, [data, range]);

  const previousAverage = average(previousWindowRows.map((row) => row.avg_score as number));
  const confidence = getConfidenceMeta(totalTasksWithExpected);
  const scoreSummary = getScoreSummary(latestScoredRow?.avg_score ?? null);
  const trend = getTrendMeta(currentAverage, previousAverage);
  const TrendIcon = trend.icon;

  const chartData = filteredRows.map((row) => ({
    label: format(new Date(`${row.date}T00:00:00`), RANGE_DAYS[range] > 30 ? "MMM d" : "d MMM"),
    score: row.avg_score,
    scoredTasks: row.tasks_with_expected,
    tasksCompleted: row.tasks_completed,
  }));

  const errorMessage = error instanceof Error ? error.message : "Failed to load scorecard.";

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold font-display">
              <Sparkles className="h-6 w-6" />
              My Scorecard
            </h1>
            <p className="text-sm text-muted-foreground">
              Trend-based efficiency view for {profile?.full_name || "your account"}.
            </p>
            {latestRow && (
              <p className="mt-1 text-xs text-muted-foreground">
                Latest rollup date: {format(new Date(`${latestRow.date}T00:00:00`), "MMM d, yyyy")}
              </p>
            )}
          </div>

          <Tabs value={range} onValueChange={(value) => setRange(value as RangeKey)} className="w-full sm:w-auto">
            <TabsList className="h-9 w-full sm:w-auto">
              <TabsTrigger value="14d" className="flex-1 sm:flex-none">14D</TabsTrigger>
              <TabsTrigger value="30d" className="flex-1 sm:flex-none">30D</TabsTrigger>
              <TabsTrigger value="90d" className="flex-1 sm:flex-none">90D</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>How to read this</AlertTitle>
          <AlertDescription>
            A score of 100 means work finished on the expected pace. Above 100 is faster than expected, below 100 is slower.
            Confidence rises as more completed tasks in the selected window include expected durations.
          </AlertDescription>
        </Alert>

        {isLoading ? (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-32 w-full" />
              ))}
            </div>
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Scorecard unavailable</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : filteredRows.length === 0 ? (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>No scorecard data yet</AlertTitle>
            <AlertDescription>
              Your scores are calculated overnight. Once you’ve completed some tracked tasks, your
              scorecard will appear here the next day.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Card>
                <CardContent className="p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <Target className="h-5 w-5 text-primary" />
                    <Badge variant={latestScoredRow?.avg_score && latestScoredRow.avg_score >= 100 ? "default" : "secondary"}>
                      {scoreSummary.label}
                    </Badge>
                  </div>
                  <p className="text-3xl font-bold font-display">
                    {latestScoredRow?.avg_score !== null && latestScoredRow?.avg_score !== undefined
                      ? Math.round(latestScoredRow.avg_score)
                      : "—"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{scoreSummary.description}</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <TrendIcon className="h-5 w-5 text-primary" />
                    <Badge variant="outline">
                      {trend.delta === null ? "No baseline" : `${trend.delta > 0 ? "+" : ""}${trend.delta}`}
                    </Badge>
                  </div>
                  <p className="text-3xl font-bold font-display">{trend.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{trend.description}</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <Badge variant={confidence.variant}>{confidence.label}</Badge>
                  </div>
                  <p className="text-3xl font-bold font-display">{totalTasksWithExpected}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{confidence.description}</p>
                  <Progress className="mt-4 h-2" value={confidence.value} />
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <Coffee className="h-5 w-5 text-primary" />
                    <Badge variant="outline">{idleShare}% idle share</Badge>
                  </div>
                  <p className="text-3xl font-bold font-display">{totalTasksCompleted}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tasks completed in this window. Active {formatDurationShort(totalActiveSeconds)}, idle {formatDurationShort(totalIdleSeconds)}.
                  </p>
                </CardContent>
              </Card>
            </div>

            {scoredRows.length === 0 ? (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>No scored trend yet</AlertTitle>
                <AlertDescription>
                  You’ve completed tasks in this period, but none had an expected time set, so a score
                  couldn’t be calculated. Ask your manager to add expected times to tasks so your trend
                  can show here.
                </AlertDescription>
              </Alert>
            ) : (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-display">Efficiency trend</CardTitle>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis domain={[0, 200]} tick={{ fontSize: 12 }} />
                      <Tooltip
                        formatter={(value: number | string, name: string) => {
                          if (name === "score") return [`${value}`, "Score"];
                          if (name === "scoredTasks") return [`${value}`, "Scored tasks"];
                          return [value, name];
                        }}
                      />
                      <ReferenceLine y={100} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                      <Line
                        type="monotone"
                        dataKey="score"
                        stroke="hsl(var(--primary))"
                        strokeWidth={3}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                        connectNulls={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline">Reference line at 100</Badge>
                    <Badge variant="outline">Selected window: {RANGE_DAYS[range]} days</Badge>
                    <Badge variant="outline">{scoredRows.length} scored day{scoredRows.length === 1 ? "" : "s"}</Badge>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-display">Daily breakdown</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Score</TableHead>
                      <TableHead className="text-right">Confidence</TableHead>
                      <TableHead className="text-right">Scored Tasks</TableHead>
                      <TableHead className="text-right">Completed</TableHead>
                      <TableHead className="text-right">Active</TableHead>
                      <TableHead className="text-right">Idle</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...filteredRows].reverse().map((row) => {
                      const rowConfidence = getConfidenceMeta(row.tasks_with_expected);
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="font-medium">
                            {format(new Date(`${row.date}T00:00:00`), "MMM d, yyyy")}
                          </TableCell>
                          <TableCell className="text-right">
                            {row.avg_score !== null ? Math.round(row.avg_score) : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge variant={rowConfidence.variant}>{rowConfidence.label}</Badge>
                          </TableCell>
                          <TableCell className="text-right">{row.tasks_with_expected}</TableCell>
                          <TableCell className="text-right">{row.tasks_completed}</TableCell>
                          <TableCell className="text-right">{formatDurationShort(row.total_active_seconds)}</TableCell>
                          <TableCell className="text-right text-destructive">
                            {formatDurationShort(row.total_idle_seconds)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-display">What improves confidence</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-muted-foreground">
                  <p>
                    Confidence comes from how many completed tasks in the selected window had expected durations.
                    More scored tasks mean the trend is more representative and less noisy.
                  </p>
                  <p>
                    Tasks without expected durations still count as completed work, but they cannot influence the score itself.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-display">Workload context</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-muted-foreground">
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Clock3 className="h-4 w-4 text-primary" />
                      Active time
                    </div>
                    <span className="font-medium text-foreground">{formatDurationShort(totalActiveSeconds)}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Coffee className="h-4 w-4 text-destructive" />
                      Idle time
                    </div>
                    <span className="font-medium text-foreground">{formatDurationShort(totalIdleSeconds)}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
