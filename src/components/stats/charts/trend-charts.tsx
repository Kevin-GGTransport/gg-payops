"use client";

import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { TrendPoint } from "@/lib/queries/stats-dimensions";
import { chartMi, chartPct, chartUsd, mdOf, tickCompact } from "./chart-format";

/**
 * 近 8 周期走势三图。三个度量各自单轴（双 Y 轴会让两个任意对齐的
 * 刻度伪造相关性），语义色与全页约定一致：里程=槽1 蓝、工资=槽3 青、
 * 空驶率=槽2 琥珀。每图单系列无 legend；完整数值在同面板的表格视图。
 */

const mileageConfig = { miles: { label: "里程", color: "var(--chart-1)" } } satisfies ChartConfig;
const payConfig = { pay: { label: "工资合计", color: "var(--chart-3)" } } satisfies ChartConfig;
const emptyRateConfig = {
  emptyRate: { label: "空驶率", color: "var(--chart-2)" }
} satisfies ChartConfig;

const axisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11 }
} as const;

export function TrendMileageChart({ points }: { points: TrendPoint[] }) {
  const data = points.map(p => ({ ...p, label: mdOf(p.start) }));
  return (
    <ChartContainer config={mileageConfig} className="h-full w-full">
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="" />
        <XAxis dataKey="label" interval={0} {...axisProps} />
        <YAxis tickFormatter={(v: number) => tickCompact(v)} width={36} {...axisProps} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent formatter={chartMi} />} />
        <Bar dataKey="miles" fill="var(--color-miles)" radius={[4, 4, 0, 0]} barSize={20}>
          {/* cap labels keep the values readable without the trend table twin */}
          <LabelList
            dataKey="miles"
            position="top"
            formatter={chartMi}
            className="fill-foreground"
            fontSize={10}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

export function TrendPayChart({ points }: { points: TrendPoint[] }) {
  const data = points.map(p => ({ ...p, label: mdOf(p.start) }));
  return (
    <ChartContainer config={payConfig} className="h-full w-full">
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="" />
        <XAxis dataKey="label" interval={0} {...axisProps} />
        <YAxis tickFormatter={(v: number) => tickCompact(v)} width={36} {...axisProps} />
        <ChartTooltip content={<ChartTooltipContent formatter={chartUsd} />} />
        <Line
          dataKey="pay"
          type="monotone"
          stroke="var(--color-pay)"
          strokeWidth={2}
          // 2px surface ring keeps dots legible where they cross the line
          dot={{ r: 4, strokeWidth: 2, stroke: "var(--background)", fill: "var(--color-pay)" }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ChartContainer>
  );
}

export function TrendEmptyRateChart({
  points,
  compact = false
}: {
  points: TrendPoint[];
  /** compact = 中央横带的迷你走势：藏轴藏网格，只留折线与悬浮提示 */
  compact?: boolean;
}) {
  const data = points.map(p => ({
    label: mdOf(p.start),
    emptyRate: p.miles > 0 ? (p.emptyMiles / p.miles) * 100 : 0
  }));
  return (
    <ChartContainer config={emptyRateConfig} className="h-full w-full">
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        {!compact && <CartesianGrid vertical={false} strokeDasharray="" />}
        {!compact && <XAxis dataKey="label" interval={0} {...axisProps} />}
        {!compact && (
          <YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={36} {...axisProps} />
        )}
        <ChartTooltip content={<ChartTooltipContent formatter={chartPct} />} />
        <Line
          dataKey="emptyRate"
          type="monotone"
          stroke="var(--color-emptyRate)"
          strokeWidth={2}
          dot={{
            r: compact ? 2.5 : 4,
            strokeWidth: 2,
            stroke: "var(--background)",
            fill: "var(--color-emptyRate)"
          }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ChartContainer>
  );
}
