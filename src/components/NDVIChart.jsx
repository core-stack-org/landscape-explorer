import React from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Title,
  Tooltip,
  Legend,
  TimeScale,
  ScatterController,
} from "chart.js";
import "chartjs-adapter-date-fns";
import { create, all } from "mathjs";
import annotationPlugin from "chartjs-plugin-annotation";
const math = create(all);

ChartJS.register(
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Title,
  Tooltip,
  Legend,
  TimeScale,
  ScatterController,
  annotationPlugin
);

// Whittaker smoothing (Eilers, 2003)
const whittakerSmooth = (y, lambda = 100, d = 2) => {
  const n = y.length;
  const E = Array.from({ length: n }, (_, i) => {
    const row = new Array(n).fill(0);
    row[i] = 1;
    return row;
  });

  let D = [];
  for (let i = 0; i < n - d; i++) {
    const row = new Array(n).fill(0);
    for (let j = 0; j <= d; j++) {
      row[i + j] = (j % 2 === 0 ? 1 : -1) * (d === 2 && j === 1 ? 2 : 1);
    }
    D.push(row);
  }

  const DT = math.transpose(D);
  const B = math.add(E, math.multiply(lambda, math.multiply(DT, D)));
  const z = math.lusolve(B, y).flat();
  return z;
};

const NDVIChart = ({
  zoiFeatures,
  waterbody,
  water_rej_data,
  years,
}) => {
  const wbUID =
  waterbody?.UID ||
  waterbody?.uid ||
  waterbody?.properties?.UID ||
  waterbody?.properties?.uid ||
  waterbody?.properties?.wb_id ||
  null;

  const matchedFeature = zoiFeatures.find(
    (feature) =>
      feature.get("UID")?.toString().trim() ===
      wbUID?.toString().trim()
  );

  if (!matchedFeature) return null;

  const normalizeYear = (iv) => {
  if (!iv || typeof iv !== "string" || !iv.includes("-")) return null;

  const clean = iv.replace(/_/g, "-").trim();
  const parts = clean.split("-");

  if (parts[0].length === 2 && parts[1].length === 2) {
    return clean;
  }

  if (parts[0].length === 4 && parts[1].length === 2) {
    return `${parts[0].slice(2)}-${parts[1]}`;
  }

  if (parts[0].length === 2 && parts[1].length === 4) {
    return `${parts[0]}-${parts[1].slice(2)}`;
  }

  if (parts[0].length === 4 && parts[1].length === 4) {
    return `${parts[0].slice(2)}-${parts[1].slice(2)}`;
  }

  return null;
};

const interventionYear = (() => {
  const f = water_rej_data?.features?.find(
    (x) =>
      x.id?.toString() === waterbody?.waterbody_id?.toString()
  );

  return normalizeYear(f?.properties?.intervention_year);
})();

const interventionDate = (() => {
  if (!interventionYear) return null;

  const startYear = Number(`20${interventionYear.split("-")[0]}`);

  return `${startYear}-07-01`;
})();
  const dynamicYears = (() => {
    if (Array.isArray(years) && years.length > 0) return years;
    const props = matchedFeature.getProperties?.() || {};
    return Object.keys(props)
      .map((k) => {
        const m = k.match(/^NDVI_(\d{4})$/);
        return m ? m[1] : null;
      })
      .filter(Boolean)
      .sort((a, b) => Number(a) - Number(b));
  })();

  const ndviPoints = [];

  dynamicYears.forEach((year) => {
    const raw = matchedFeature.get(`NDVI_${year}`);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        Object.entries(parsed).forEach(([date, value]) => {
          ndviPoints.push({ x: date, y: value });
        });
      } catch (err) {
        console.error(`Error parsing NDVI_${year}:`, err);
      }
    }
  });

  if (!ndviPoints.length) return null;

  ndviPoints.sort((a, b) => new Date(a.x) - new Date(b.x));

  // Prepare Y values but replace negatives with nearest neighbor interpolation
  const yValues = ndviPoints.map((pt) => (pt.y >= 0 ? pt.y : null));

  // Simple linear interpolation for missing (negative) values
  const interpolated = [...yValues];
  for (let i = 0; i < interpolated.length; i++) {
    if (interpolated[i] === null) {
      // find previous and next non-null
      let prevIndex = i - 1;
      while (prevIndex >= 0 && interpolated[prevIndex] === null) prevIndex--;
      let nextIndex = i + 1;
      while (
        nextIndex < interpolated.length &&
        interpolated[nextIndex] === null
      )
        nextIndex++;
      if (prevIndex >= 0 && nextIndex < interpolated.length) {
        const ratio = (i - prevIndex) / (nextIndex - prevIndex);
        interpolated[i] =
          interpolated[prevIndex] +
          ratio * (interpolated[nextIndex] - interpolated[prevIndex]);
      } else {
        interpolated[i] =
          prevIndex >= 0
            ? interpolated[prevIndex]
            : interpolated[nextIndex] || 0;
      }
    }
  }

  // Smooth the interpolated values
  const smoothed = whittakerSmooth(interpolated, 2, 2);

  const smoothedCurve = ndviPoints.map((pt, idx) => ({
    x: pt.x,
    y: smoothed[idx],
  }));

  const data = {
    datasets: [
      {
        label: `NDVI Raw`,
        type: "scatter",
        data: ndviPoints.map((pt) => (pt.y >= 0 ? pt : { ...pt, y: null })),
        backgroundColor: "#4caf50",
        pointRadius: 4,
        pointHoverRadius: 6,
        spanGaps: false, // raw scatter won't connect
      },
      {
        label: `Whittaker Smoothed`,
        type: "line",
        data: smoothedCurve,
        borderColor: "blue",
        borderWidth: 2,
        pointRadius: 0,
        spanGaps: true, // connect line over skipped points
      },
       {
      label: `Black line = Intervention Year (${interventionYear})`,
      data: [],
      borderColor: "black",
      backgroundColor: "black",
      borderWidth: 3,
      pointRadius: 0,
      type: "line",
    },
    ],
  };

  const options = {
    maintainAspectRatio: false,
    responsive: true,
    layout: {
      padding: { bottom: -24 }, // same padding for both
    },

    plugins: {
      
      legend: { display: true },
      position: "top",
      tooltip: { mode: "index", intersect: false },
          annotation: {
  annotations: interventionDate
    ? {
        interventionLine: {
          type: "line",
          scaleID: "x",
          value: interventionDate,
          borderColor: "black",
          borderWidth: 2,
          label: {
            content: `Intervention Year (${interventionYear})`,
            enabled: true,
            position: "start",
            color: "black",
            font: {
              weight: "bold",
            },
          },
        },
      }
    : {},
},
    },

    scales: {
      x: {
        type: "time",
        time: {
          unit: "month",
          tooltipFormat: "yyyy-MM-dd",
          displayFormats: { month: "MMM yyyy" },
        },
        title: { display: true, text: "Date" },
      },
      y: {
        title: { display: true, text: "NDVI" },
        min: 0,
        max: 0.7,
      },
    },
  };

  return <Line data={data} options={options} />;
};

export default NDVIChart;
