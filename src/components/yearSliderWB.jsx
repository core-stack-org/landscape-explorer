import { useEffect, useState, useRef, useMemo } from "react";
import { useRecoilState } from "recoil";
import { yearAtom, yearAtomFamily } from "../store/locationStore.jsx";

const normalizeToLulcValue = (raw) => {
  if (!raw) return null;
  const s = String(raw).trim();
  const mFull = s.match(/^20(\d{2})[-_]20(\d{2})$/);
  if (mFull) return `${mFull[1]}_${mFull[2]}`;
  const mShort = s.match(/^(\d{2})[-_](\d{2})$/);
  if (mShort) return `${mShort[1]}_${mShort[2]}`;
  const mSingle = s.match(/^20(\d{2})$/);
  if (mSingle) {
    const start = Number(mSingle[1]);
    return `${String(start).padStart(2, "0")}_${String(start + 1).padStart(2, "0")}`;
  }
  return s.replace("-", "_");
};

const YearSliderWB = ({ currentLayer, sliderId = null, interventionYear, years = [] }) => {
  const yearDataLulc = useMemo(
    () => (Array.isArray(years) ? years : []),
    [years]
  );
  const [sliderWidth, setSliderWidth] = useState(0);
  const sliderWrapRef = useRef(null);

  const [yearValue, setYearAtom] = useRecoilState(
    sliderId ? yearAtomFamily(sliderId) : yearAtom
  );

  const normIntervention = normalizeToLulcValue(interventionYear);

  const interventionIndex = normIntervention
    ? yearDataLulc.findIndex((y) => y.value === normIntervention)
    : -1;

  const [currentValue, setCurrentValue] = useState(Math.max(0, yearDataLulc.length - 1));
  const [showTooltip, setShowTooltip] = useState(false);

  useEffect(() => {
    if (!yearDataLulc.length) return;
    if (normIntervention && interventionIndex !== -1) {
      setYearAtom(normIntervention);
      setCurrentValue(interventionIndex);
      return;
    }
    const latestIdx = yearDataLulc.length - 1;
    setCurrentValue(latestIdx);
    setYearAtom(yearDataLulc[latestIdx].value);
  }, [normIntervention, interventionIndex, yearDataLulc, setYearAtom]);

  useEffect(() => {
    if (!sliderWrapRef.current) return;

    const updateWidth = () => {
      setSliderWidth(sliderWrapRef.current.offsetWidth);
    };

    updateWidth();

    const ro = new ResizeObserver((entries) => {
      setSliderWidth(entries[0].contentRect.width);
    });

    ro.observe(sliderWrapRef.current);

    return () => ro.disconnect();
  }, []);

  const isLulcLayerActive = (() => {
    if (!currentLayer) return false;

    if (typeof currentLayer === "object" && currentLayer.name) {
      return (
        currentLayer.name === "avg_double_cropped" ||
        currentLayer.name.includes("LULC") ||
        currentLayer.name.includes("lulc") ||
        currentLayer.name.includes("lulcWaterrej")
      );
    }

    if (Array.isArray(currentLayer)) {
      return currentLayer.some(
        (layer) =>
          layer.name === "avg_double_cropped" ||
          layer.name === "built_up_area" ||
          layer.name.includes("LULC") ||
          layer.name.includes("lulc")
      );
    }

    return false;
  })();

  useEffect(() => {
    if (!yearValue) return;

    const index = yearDataLulc.findIndex((y) => y.value === yearValue);
    if (index !== -1) {
      setCurrentValue(index);
    }
  }, [yearValue, yearDataLulc]);

  const handleSliderChange = (e) => {
    const index = parseInt(e.target.value, 10);
    setCurrentValue(index);
    setYearAtom(yearDataLulc[index].value);
  };

  if (!isLulcLayerActive || !yearDataLulc.length) return null;
  const maxIndex = Math.max(1, yearDataLulc.length - 1);
  const safeCurrentValue = Math.min(currentValue, yearDataLulc.length - 1);
  const getPosPx = (index) => {
    if (!sliderWidth) return 0;

    return (index / maxIndex) * sliderWidth;
  };

  return (
    <div className="w-full mx-auto">
      <div className="relative">
        <div className="bg-white bg-opacity-70 rounded-lg px-4 py-2">
                 <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
           <span className="text-sm font-semibold text-gray-800">
             Year Slider
          </span>
          {interventionYear && (
            <span className="text-xs text-gray-500 bg-gray-100 border border-gray-200 rounded-md px-3 py-1">
              Intervention: {interventionYear}
            </span>
          )}
        </div>

          <div className="relative">
            {showTooltip && (
              <div
                className="absolute -top-8 transform -translate-x-1/2 bg-white rounded px-2 py-1 text-xs shadow"
                style={{
                  left: `${(safeCurrentValue / maxIndex) * 100}%`,
                }}
              >
                {yearDataLulc[safeCurrentValue]?.label}
              </div>
            )}

<div className="flex items-center gap-2">
                  <span className="text-xs text-gray-600 min-w-[70px]">
                {yearDataLulc[0].label}
              </span>

              {/* Slider */}
              <div ref={sliderWrapRef} className="flex-grow">
                <input
                    type="range"
                    min={0}
                    max={yearDataLulc.length - 1}
                    value={safeCurrentValue}
                    onChange={handleSliderChange}
                    onMouseEnter={() => setShowTooltip(true)}
                    onMouseLeave={() => setShowTooltip(false)}
                    className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                    style={{
                    "--thumb-color": "#3B82F6",
                    "--track-color": "#E5E7EB",
                    }}
                />
                </div>

              <span className="text-xs text-gray-600 min-w-[70px] text-right">
                {yearDataLulc[yearDataLulc.length - 1].label}
              </span>
            </div>

        {/* Year labels */}
        <div className="relative mt-3 h-10 overflow-visible mx-[70px]">
{/* Intervention line */}
{interventionIndex !== -1 && (
  <div
    className="absolute top-0 h-full w-[2px] bg-red-500"
    style={{
      left: `${getPosPx(interventionIndex)}px`,
      transform: "translateX(-50%)",
      zIndex: 20,
    }}
  />
)}

{/* Year labels */}
{sliderWidth > 0 &&
  yearDataLulc.map(({ label }, index) => (
    <div
      key={index}
      className="absolute text-[10px] text-gray-500 whitespace-nowrap"
      style={{
        left: `${getPosPx(index)}px`,
        top: "20px",
        transform: "translateX(-50%) rotate(-40deg)",
      }}
    >
      {label.replace("-20", "-")}
    </div>
  ))}

</div>

<div className="flex items-center gap-4 pt-3">
           <span className="text-xs text-gray-500">
             {/* Selected: {yearDataLulc[currentValue].label} */}
           </span>
         </div>

          </div>
        </div>
      </div>

      {/* SLIDER STYLE */}
      <style jsx>{`
        input[type="range"] {
          -webkit-appearance: none;
          appearance: none;
          height: 6px;
          border-radius: 3px;
          background: var(--track-color);
        }

        input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--thumb-color);
          border: 2px solid white;
          cursor: pointer;
        }

        input[type="range"]::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--thumb-color);
          border: 2px solid white;
          cursor: pointer;
        }
      `}</style>
    </div>
  );
};

export default YearSliderWB;


