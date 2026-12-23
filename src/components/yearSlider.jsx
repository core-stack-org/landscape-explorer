import { useEffect } from "react";
import { useRecoilState } from "recoil";
import { CalendarDays } from "lucide-react";
import { yearAtom } from "../store/locationStore.jsx";
import {
  colorInk, colorMuted, colorBorder, colorSurface, colorPrimaryHover, colorPrimaryLight,
} from "./rightSidebar/sidebarTokens";

// The LULC years on GeoServer (LULC_<value>_<district>_<tehsil>_level_3).
// Add a new year here and it appears on the slider.
export const LULC_YEARS = [
  { label: "2017-18", value: "17_18" },
  { label: "2018-19", value: "18_19" },
  { label: "2019-20", value: "19_20" },
  { label: "2020-21", value: "20_21" },
  { label: "2021-22", value: "21_22" },
  { label: "2022-23", value: "22_23" },
  { label: "2023-24", value: "23_24" },
  { label: "2024-25", value: "24_25" },
  { label: "2025-26", value: "25_26" },
];

const LAST = LULC_YEARS.length - 1;
const THUMB = 16;

// A range thumb's centre stops half a thumb short of each end of the track, so
// the fill and the labels are measured the same way to line up with it.
const thumbCentre = (index) => `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${index / LAST})`;

const isLulcLayer = ({ name = "" }) => (
  name === "avg_double_cropped" || name === "built_up_area" || name.toLowerCase().includes("lulc")
);

const YearSlider = ({ currentLayer }) => {
  const [year, setYear] = useRecoilState(yearAtom);
  const found = LULC_YEARS.findIndex((item) => item.value === year);
  const index = found === -1 ? LAST : found;

  useEffect(() => {
    if (found === -1) setYear(LULC_YEARS[LAST].value);
  }, [found, setYear]);

  if (![currentLayer].flat().some((layer) => layer && isLulcLayer(layer))) return null;

  return (
    <div
      className="year-slider w-full rounded-xl px-4 pt-3 pb-2.5 shadow-md"
      style={{ background: colorSurface, border: `1px solid ${colorBorder}` }}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap" style={{ color: colorInk }}>
          <CalendarDays size={14} className="year-slider-minor" style={{ color: colorPrimaryHover }} aria-hidden="true" />
          Land use year
        </span>
        <span
          className="text-[12px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap"
          style={{ background: colorPrimaryLight, color: colorPrimaryHover }}
        >
          {LULC_YEARS[index].label}
        </span>
      </div>

      <input
        type="range"
        min={0}
        max={LAST}
        step={1}
        value={index}
        onChange={(event) => setYear(LULC_YEARS[Number(event.target.value)].value)}
        aria-label="Land use year"
        aria-valuetext={LULC_YEARS[index].label}
        className="year-slider-input"
        style={{
          background: `linear-gradient(to right, ${colorPrimaryHover} ${thumbCentre(index)}, ${colorBorder} ${thumbCentre(index)})`,
        }}
      />

      {/* The range input already covers keyboard and screen reader use, so these
          are a mouse shortcut and stay out of the tab order. */}
      <div className="relative h-[18px] mt-1.5" aria-hidden="true">
        {LULC_YEARS.map(({ label, value }, i) => (
          <button
            key={value}
            type="button"
            tabIndex={-1}
            onClick={() => setYear(value)}
            className={`absolute top-0 -translate-x-1/2 px-0.5 text-[10px] leading-[18px] whitespace-nowrap ${i % 2 ? "year-slider-minor" : ""}`}
            style={{
              left: thumbCentre(i),
              color: i === index ? colorPrimaryHover : colorMuted,
              fontWeight: i === index ? 700 : 500,
            }}
          >
            {label.slice(2)}
          </button>
        ))}
      </div>

      <style>{`
        .year-slider { container-type: inline-size; }
        @container (max-width: 300px) { .year-slider-minor { display: none; } }
        .year-slider-input {
          -webkit-appearance: none;
          appearance: none;
          display: block;
          width: 100%;
          height: 6px;
          margin: 5px 0;
          border-radius: 999px;
          cursor: pointer;
          outline: none;
        }
        .year-slider-input::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: ${THUMB}px;
          height: ${THUMB}px;
          border-radius: 50%;
          background: ${colorPrimaryHover};
          border: 2px solid #fff;
          box-shadow: 0 1px 4px rgba(51, 46, 74, 0.4);
        }
        .year-slider-input::-moz-range-thumb {
          box-sizing: border-box;
          width: ${THUMB}px;
          height: ${THUMB}px;
          border-radius: 50%;
          background: ${colorPrimaryHover};
          border: 2px solid #fff;
          box-shadow: 0 1px 4px rgba(51, 46, 74, 0.4);
        }
        .year-slider-input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px ${colorBorder}; }
        .year-slider-input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 4px ${colorBorder}; }
      `}</style>
    </div>
  );
};

export default YearSlider;
