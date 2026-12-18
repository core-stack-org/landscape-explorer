import { useMemo } from 'react';
import Select from 'react-select';

const SelectButton = ({ stateData, handleItemSelect, setState, currVal, isClearable }) => {
  // ---------- sort by label, keeping original untouched ----------
  const sortedOptions = useMemo(() => {
    if (!Array.isArray(stateData)) return [];
    return [...stateData].sort((a, b) =>
      String(a?.label ?? "").localeCompare(String(b?.label ?? ""))
    );
  }, [stateData]);

  const customStyles = {
    container: (provided) => ({ ...provided, width: '100%' }),
    control: (base, state) => ({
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
        onChange={(e) => handleItemSelect(setState, e)}
        isDisabled={!Array.isArray(stateData)}
        isClearable={isClearable}
      />
    </div>
  );
};

export default SelectButton;