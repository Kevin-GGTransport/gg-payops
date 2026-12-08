"use client";

import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from "@/components/ui/chart";
import { chartMi } from "./chart-format";

const chartConfig = {
  loadedMiles: { label: "载货里程", color: "var(--chart-1)" },
  emptyMiles: { label: "空驶里程", color: "var(--chart-2)" }
} satisfies ChartConfig;

export type OperationMilesDatum = {
  name: string;
  loadedMiles: number;
  emptyMiles: number;
};

/**
 * 04 按操作类型堆积条形图：每根条 = 该操作的里程，按「载货腿 / 空驶腿」
 * （load_no 实际解析口径）两段堆积，直接读全队空驶结构。两系列 → 带
 * legend；段内不标值（堆积段没有自由端），数值由 tooltip 与旁表承载。
 */
export function OperationMilesChart({ data }: { data: OperationMilesDatum[] }) {
  // Descending by total miles so the heaviest operation lands on top
  const rows = [...data]
    .sort((a, b) => b.loadedMiles + b.emptyMiles - (a.loadedMiles + a.emptyMiles))
    .map(d => ({ ...d, total: d.loadedMiles + d.emptyMiles }));
  return (
    <ChartContainer config={chartConfig} className="h-full w-full">
      <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 64, top: 4, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={84} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <CartesianGrid horizontal={false} strokeDasharray="" />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent formatter={chartMi} />}
        />
        <ChartLegend content={<ChartLegendContent className="text-[11px]" />} />
        <Bar dataKey="loadedMiles" stackId="miles" fill="var(--color-loadedMiles)" barSize={16} />
        <Bar dataKey="emptyMiles" stackId="miles" fill="var(--color-emptyMiles)" barSize={16} radius={[0, 4, 4, 0]}>
          <LabelList
            dataKey="total"
            position="right"
            formatter={chartMi}
            className="fill-foreground"
            fontSize={11}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
