import { useCallback, useMemo } from 'react';
import Select from 'react-select';
import { scoreFuzzyMatch } from '../../utils/fuzzySearch';

const SelectButton = ({ stateData, handleItemSelect, setState, currVal, isClearable }) => {
  // ---------- sort by label, keeping original untouched ----------
  const sortedOptions = useMemo(() => {
    if (!Array.isArray(stateData)) return [];
    return [...stateData].sort((a, b) =>
      String(a?.label ?? '').localeCompare(String(b?.label ?? ''))
    );
  }, [stateData]);

  const fuzzyFilterOption = useCallback((option, rawInput) => {
    const query = String(rawInput || '').trim();
    if (!query) return true;
    const data = option?.data || {};
    const candidates = [
      option?.label,
      option?.value,
      data.state_id,
      data.district_id,
      data.block_id,
      data.tehsil_id,
    ].filter((val) => val !== undefined && val !== null && val !== '');
    return scoreFuzzyMatch(query, candidates) >= 0.45;
  }, []);

  const customStyles = {
    container: (provided) => ({ ...provided, width: '100%' }),
    control: (base) => ({
      ...base,
      borderColor: 'black',
      backgroundColor: 'white',
      textAlign: 'center',
      width: '100%',
    }),
    option: (styles, { isFocused, isSelected }) => ({
      ...styles,
      color: '#111827',
      backgroundColor: isSelected
        ? '#11182732'
        : isFocused
        ? '#11182717'
        : undefined,
      ':active': { ...styles[':active'], backgroundColor: '#11182717' },
    }),
    menu: (provided) => ({ ...provided, width: '100%' }),
  };

  return (
    <div className="w-full">
      <Select
        styles={customStyles}
        options={sortedOptions}
        value={currVal}
        filterOption={fuzzyFilterOption}
        onChange={(e) => handleItemSelect(setState, e)}
        isDisabled={!Array.isArray(stateData)}
        isClearable={isClearable}
      />
    </div>
  );
};

export default SelectButton;
