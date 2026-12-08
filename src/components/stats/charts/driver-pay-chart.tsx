"use client";

import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { chartUsd } from "./chart-format";

const chartConfig = {
  pay: { label: "工资合计", color: "var(--chart-3)" }
} satisfies ChartConfig;

export type DriverPayDatum = {
  name: string;
  pay: number;
  /** de-emphasis bucket ("其余 N 人") - true only on the gray aggregate */
  other?: boolean;
};

const TOP_N = 10;

/**
 * 03 按司机条形图：单度量（工资）Top N + 「其余」去强调灰桶；类目轴
 * 承载司机名、条尖直接标值，无 legend（单系列，灰桶由轴标签点名）。
 * 趟数/里程/空驶率在旁表的表格视图里，不挤进 tooltip。
 */
export function DriverPayChart({ data }: { data: DriverPayDatum[] }) {
  const top = data.slice(0, TOP_N);
  const rest = data.slice(TOP_N);
  const shown = [...top];
  if (rest.length > 0) {
    shown.push({
      name: `其余 ${rest.length} 人`,
      pay: rest.reduce((acc, r) => acc + r.pay, 0),
      other: true
    });
  }
  // Rows arrive pay-desc from SQL - recharts' vertical layout places the
  // first category at the top, so the order already reads top-paid first
  const rows = shown;
  return (
    <ChartContainer config={chartConfig} className="h-full w-full">
      <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 64, top: 4, bottom: 4 }}>
        {/* Hidden numeric value axis - without it v3 falls back to a category
            axis and bar widths stop tracking the value */}
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="name"
          width={76}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11 }}
        />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent formatter={chartUsd} />}
        />
        <Bar dataKey="pay" barSize={16} radius={[0, 4, 4, 0]}>
          {rows.map(row => (
            <Cell key={row.name} fill={row.other ? "var(--chart-6)" : "var(--color-pay)"} />
          ))}
          <LabelList
            dataKey="pay"
            position="right"
            formatter={chartUsd}
            className="fill-foreground"
            fontSize={11}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
