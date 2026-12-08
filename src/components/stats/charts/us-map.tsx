"use client";

import { useRef, useState } from "react";
import { geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { FeatureCollection, Geometry } from "geojson";
import statesTopo from "us-atlas/states-albers-10m.json";

import { cn } from "@/lib/utils";

/**
 * 美国地图（驾驶舱中央）：us-atlas 的 -albers 版是 d3.geoAlbersUsa
 * 预投影 TopoJSON（975×610，AK/HI 内嵌）——注意必须用 albers 版，
 * states-10m.json 是未投影经纬度，identity 渲染会缩成一个小点。
 * geoPath 免投影直渲染；各州按本周期里程做单色顺序热力（钢蓝底 →
 * 青亮）。有数据的州直接标缩写；悬停出明细卡（州名/里程/占比）；
 * 图下排名条让「哪个州跑了多少」不用悬停也能读。
 */

const topo = statesTopo as unknown as Topology;
const us = feature(topo, topo.objects.states as GeometryCollection) as unknown as
  FeatureCollection<Geometry, { name: string }>;
const pathGen = geoPath(); // identity projection - coordinates are pre-projected

/** Census state name -> USPS abbrev (matches fuel_detail's stateCode) */
const ABBR: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", "District of Columbia": "DC",
  Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL",
  Indiana: "IN", Iowa: "IA", Kansas: "KS", Kentucky: "KY", Louisiana: "LA",
  Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI",
  Minnesota: "MN", Mississippi: "MS", Missouri: "MO", Montana: "MT",
  Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
  "New Mexico": "NM", "New York": "NY", "North Carolina": "NC",
  "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK", Oregon: "OR",
  Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC",
  "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT",
  Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV",
  Wisconsin: "WI", Wyoming: "WY", "Puerto Rico": "PR"
};

export type StateMileDatum = { state: string; miles: number };

/** Sequential ramp: steel navy floor -> bright cyan, gamma-lifted for small values */
function ramp(t: number): string {
  const g = Math.pow(Math.max(0, Math.min(1, t)), 0.55);
  const from = [43, 84, 122];
  const to = [56, 189, 248];
  const mix = from.map((c, i) => Math.round(c + (to[i] - c) * g));
  return `rgb(${mix[0]} ${mix[1]} ${mix[2]})`;
}

const fmtMi = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;

type HoverInfo = {
  name: string;
  abbr: string;
  miles: number;
  share: number;
  x: number;
  y: number;
  /** container width captured at hover time - keeps the card inside the panel */
  maxX: number;
};

export function USMap({
  data,
  className
}: {
  data: StateMileDatum[];
  className?: string;
}) {
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const byAbbr = new Map(data.map(d => [d.state, d.miles]));
  const max = data.reduce((acc, d) => Math.max(acc, d.miles), 0);
  const total = data.reduce((acc, d) => acc + d.miles, 0);
  const ranked = data.filter(d => d.miles > 0).sort((a, b) => b.miles - a.miles);

  return (
    <div
      ref={wrapRef}
      className={cn("relative flex min-h-0 flex-col", className)}
    >
      <svg
        viewBox="-60 13 1020 600"
        className="min-h-0 w-full flex-1"
        role="img"
        aria-label="各州里程分布地图"
        onMouseLeave={() => setHover(null)}
      >
        {us.features.map(f => {
          const abbr = ABBR[f.properties.name];
          const miles = abbr ? byAbbr.get(abbr) : undefined;
          const has = miles !== undefined && miles > 0;
          const fill = has && max > 0 ? ramp(miles / max) : "rgb(40 74 108 / 85%)";
          const label =
            has ? `${f.properties.name}：${Math.round(miles).toLocaleString("en-US")} mi` : (f.properties.name ?? "");
          return (
            <path
              key={String(f.id)}
              d={pathGen(f) ?? undefined}
              fill={fill}
              stroke={hover?.abbr === abbr ? "#bae6fd" : "#0a1526"}
              strokeWidth={hover?.abbr === abbr ? 1.4 : 0.6}
              onMouseEnter={e => {
                if (!abbr) return;
                const box = wrapRef.current?.getBoundingClientRect();
                setHover({
                  name: f.properties.name,
                  abbr,
                  miles: miles ?? 0,
                  share: total > 0 && has ? (miles / total) * 100 : 0,
                  x: box ? e.clientX - box.left : 0,
                  y: box ? e.clientY - box.top : 0,
                  maxX: box?.width ?? 0
                });
              }}
            >
              <title>{label}</title>
            </path>
          );
        })}
        {/* On-map abbreviations for states that carry mileage this period */}
        {us.features.map(f => {
          const abbr = ABBR[f.properties.name];
          const miles = abbr ? byAbbr.get(abbr) : undefined;
          if (miles === undefined || miles <= 0) return null;
          const [cx, cy] = pathGen.centroid(f);
          if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
          return (
            <text
              key={`lbl-${f.id}`}
              x={cx}
              y={cy}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={15}
              className="pointer-events-none fill-[#eaf6ff] font-mono font-semibold"
              style={{ paintOrder: "stroke", stroke: "#0a1526", strokeWidth: 3 }}
            >
              {abbr}
            </text>
          );
        })}
      </svg>

      {/* Hover detail card */}
      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded-sm border border-sky-400/40 bg-[#0e2138]/95 px-3 py-2 shadow-lg"
          style={{
            left: Math.min(hover.x + 14, Math.max(hover.maxX - 170, 4)),
            top: Math.max(hover.y - 10, 4)
          }}
        >
          <div className="text-xs font-semibold text-[#eaf6ff]">{hover.name}</div>
          <div className="mt-0.5 font-mono text-[11px] text-[#b9d0e8]">
            {hover.miles > 0
              ? `${Math.round(hover.miles).toLocaleString("en-US")} mi · 占 ${hover.share.toFixed(1)}%`
              : "本周期无登记里程"}
          </div>
        </div>
      )}

      {/* Per-state mileage chips: the "where & how much" readout without hover */}
      {ranked.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-2 pt-2">
          {ranked.slice(0, 6).map(d => (
            <span
              key={d.state}
              className="rounded-sm border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 font-mono text-[11px] text-[#cfe7fb]"
            >
              <b className="font-semibold text-[#eaf6ff]">{d.state}</b> {fmtMi(d.miles)} mi
              {total > 0 ? ` · ${((d.miles / total) * 100).toFixed(0)}%` : ""}
            </span>
          ))}
          {ranked.length > 6 && (
            <span className="font-mono text-[11px] text-[#b9d0e8]">+{ranked.length - 6} 州</span>
          )}
        </div>
      )}

      {/* Sequential color scale */}
      <div className="flex items-center gap-2 px-2 pb-1 pt-2 text-[11px] text-muted-foreground">
        <span>里程少</span>
        <span
          className="h-1.5 flex-1 rounded-full"
          style={{ background: "linear-gradient(90deg, rgb(43 84 122), #38bdf8)" }}
          aria-hidden="true"
        />
        <span>多 · 最高 {Math.round(max).toLocaleString("en-US")} mi</span>
      </div>
    </div>
  );
}
