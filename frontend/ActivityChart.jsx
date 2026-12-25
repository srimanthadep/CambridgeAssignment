import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

// Its own file so the charting library loads after the page is already usable.
export default function ActivityChart({ months }) {
  return (
    <ResponsiveContainer>
      <AreaChart
        data={months}
        margin={{ left: -28, right: 14, top: 8, bottom: 0 }}
      >
        <CartesianGrid
          vertical={false}
          strokeDasharray="4 4"
          stroke="var(--line)"
        />
        <XAxis
          dataKey="month"
          tickMargin={10}
          axisLine={false}
          tickLine={false}
        />
        <YAxis axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip
          contentStyle={{
            background: "var(--card)",
            borderRadius: 12,
            borderColor: "var(--line)",
          }}
        />
        {["Calls", "Follow-ups"].map((name, i) => {
          let color = i ? "#12b981" : "var(--brand)";
          return (
            <React.Fragment key={name}>
              <defs>
                <linearGradient id={"fill" + i} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity=".22" />
                  <stop offset="100%" stopColor={color} stopOpacity=".01" />
                </linearGradient>
              </defs>
              <Area
                isAnimationActive={false}
                type="monotone"
                dataKey={name}
                stroke={color}
                strokeWidth={2.6}
                fill={"url(#fill" + i + ")"}
                dot={{ r: 3.5, fill: "var(--card)", strokeWidth: 2 }}
              />
            </React.Fragment>
          );
        })}
      </AreaChart>
    </ResponsiveContainer>
  );
}
