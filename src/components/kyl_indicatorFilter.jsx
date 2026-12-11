import { Info } from "lucide-react";
import ToggleButton from "./buttons/toggle_button_kyl";
import { toast } from "react-hot-toast";

const KYLIndicatorFilter = ({
    filter,
    onFilterChange,
    isDisabled,
    getFormattedSelectedFilters,
    toggleStates,
    handleLayerSelection,
    showConnectivityRef,
    isInfoOpen,
    onToggleInfo,
}) => {
    
    const isOptionSelected = (option) => {
        const formattedFilters = getFormattedSelectedFilters();
        const selectedFilter = formattedFilters.find(f => f.name === filter.name);
        if (!selectedFilter) {
            return false;
        }
        return selectedFilter.values.includes(option.label);
    };

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-200">
                <h3 className="flex-1 min-w-0 text-[12.5px] font-semibold text-gray-900 leading-tight">
                    {filter.label}
                </h3>
                <div className="flex items-center gap-1.5 shrink-0">
                    {filter.description && (
                        <button
                            type="button"
                            data-filter-info-btn="true"
                            onClick={(e) => {
                                e.stopPropagation();
                                onToggleInfo?.(filter, e.currentTarget);
                            }}
                            aria-label={`About ${filter.label}`}
                            aria-expanded={!!isInfoOpen}
                            title="About this filter"
                            className={`w-5 h-5 rounded-full inline-flex items-center justify-center transition-all cursor-pointer focus:outline-none ${
                                isInfoOpen
                                    ? "bg-indigo-600 text-white shadow-[0_0_0_2px_rgba(79,70,229,0.2)]"
                                    : "text-indigo-500 hover:bg-indigo-50 hover:text-indigo-700"
                            }`}
                        >
                            <Info className="w-3.5 h-3.5" />
                        </button>
                    )}
                    <ToggleButton 
                        isOn={toggleStates[filter.name]} 
                        toggleSwitch={() => {
                            if (showConnectivityRef.current) {
                                toast.error(
                                    "Please turn off MWS Connectivity before using Visualize."
                                );
                                return;
                            }
                            handleLayerSelection(filter)}}
                    />
                </div>
            </div>
            <div className="space-y-2 pt-1">
                {filter.values.map((option) => (
                    <label
                        key={option.label}
                        className={`flex items-center gap-2 text-sm p-2 rounded transition-colors ${
                            isDisabled
                                ? "opacity-50 cursor-not-allowed"
                                : "cursor-pointer hover:bg-gray-100"
                        }`}
                    >
                        <input
                            type="checkbox"
                            name={filter.name}
                            checked={isOptionSelected(option)}
                            onChange={(e) => onFilterChange(filter.name, option, e.target.checked)}
                            disabled={isDisabled}
                            className="w-4 h-4 border-gray-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed"
                        />
                        <span className="text-gray-700">{option.label}</span>
                    </label>
                ))}
            </div>
        </div>
    );
};
export default KYLIndicatorFilter;