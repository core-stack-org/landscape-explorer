import { act, fireEvent, render, screen } from '@testing-library/react';
import WaterbodyTab from './WaterbodyTab';

// Trimmed from the live feature for waterbody 4449790, which is the record the
// panel's fields were chosen against. Most of this layer's fields come back as
// the literal string "NA" rather than being absent.
const riverProps = {
  UID: '4449790',
  wb_id: 4449790,
  waterbody_type: 'river',
  waterbody_type_name: 'Numbil Oraumil',
  basin: 'lower_ganga',
  category_sq_m: '5000 and above',
  category_ha: '0.5 and above',
  wbSizeCategory: 'small',
  wbCategory: 'onRiver',
  wbDrainage: 'offDrainage',
  water_body_name: 'NA',
  'Village Name': 'NA',
};

function renderTab(properties) {
  return render(
    <WaterbodyTab waterbody={{ id: properties.UID, properties }} view="overview" onSelectView={() => {}} />,
  );
}

it('titles the panel with the waterbody name when the layer carries one', () => {
  renderTab(riverProps);
  expect(screen.getByText('Numbil Oraumil')).toBeTruthy();
  // The type joins the id on the subtitle rather than taking a row of its own.
  expect(screen.getByText('River · 4449790')).toBeTruthy();
  expect(screen.queryByText('Type')).toBeNull();
});

it('falls back to a type row when the record has no name', () => {
  renderTab({ ...riverProps, waterbody_type_name: 'NA' });
  expect(screen.getByText('Waterbody')).toBeTruthy();
  expect(screen.getByText('Type')).toBeTruthy();
  expect(screen.getByText('River')).toBeTruthy();
  expect(screen.getByText('4449790')).toBeTruthy();
});

it('shows the basin, title-cased out of its snake-cased value', () => {
  renderTab(riverProps);
  expect(screen.getByText('Basin')).toBeTruthy();
  expect(screen.getByText('Lower Ganga')).toBeTruthy();
});

it('pairs the size category with the square-metre band', () => {
  renderTab(riverProps);
  expect(screen.getByText('Size')).toBeTruthy();
  expect(screen.getByText('Small · 5000 and above m²')).toBeTruthy();
});

it('shows the band alone when only one of the two size fields is set', () => {
  renderTab({ ...riverProps, wbSizeCategory: null });
  expect(screen.getByText('5000 and above m²')).toBeTruthy();
});

it('treats "NA" as missing rather than printing it', () => {
  renderTab({
    UID: '4449790',
    waterbody_type: 'NA',
    waterbody_type_name: 'NA',
    basin: 'NA',
    category_sq_m: 'NA',
    wbSizeCategory: 'NA',
  });
  expect(screen.queryByText(/NA/)).toBeNull();
  expect(screen.queryByText('Basin')).toBeNull();
  expect(screen.queryByText('Size')).toBeNull();
  expect(screen.queryByText('Type')).toBeNull();
  expect(screen.getByText('Waterbody')).toBeTruthy();
});

it('lists every micro-watershed the waterbody spans', () => {
  renderTab({ ...riverProps, mws_uid_list: '12_355341|12_355643|12_359307' });
  expect(screen.getByText(/In micro-watersheds 12_355341, 12_355643, 12_359307\./)).toBeTruthy();
});

it('keeps the sentence singular for a waterbody in one micro-watershed', () => {
  renderTab({ ...riverProps, mws_uid_list: '12_355341' });
  expect(screen.getByText(/In micro-watershed 12_355341\./)).toBeTruthy();
});

it('still reads the older single-value MWS field when a record has it', () => {
  renderTab({ ...riverProps, MWS_UID: '12_356033', mws_uid_list: '12_355341|12_355643' });
  expect(screen.getByText(/In micro-watershed 12_356033\./)).toBeTruthy();
});

it('says nothing about micro-watersheds when the record names none', () => {
  renderTab({ ...riverProps, mws_uid_list: 'NA' });
  expect(screen.queryByText(/In micro-watershed/)).toBeNull();
});

it('names the villages the waterbody covers, parsed out of the JSON array', () => {
  renderTab({ ...riverProps, intersecting_villages: '["Goasol","Sugapahari"]' });
  expect(screen.getByText('Villages')).toBeTruthy();
  expect(screen.getByText('Goasol, Sugapahari')).toBeTruthy();
});

it('falls back to the joined village names when the array is absent', () => {
  renderTab({ ...riverProps, covering_village_names: 'Goasol, Sugapahari' });
  expect(screen.getByText('Villages')).toBeTruthy();
  expect(screen.getByText('Goasol, Sugapahari')).toBeTruthy();
});

it('uses the singular label for a single village', () => {
  renderTab({ ...riverProps, intersecting_villages: '["Goasol"]' });
  expect(screen.getByText('Village')).toBeTruthy();
  expect(screen.getByText('Goasol')).toBeTruthy();
});

it('shows the stream order and the catchment area in hectares', () => {
  renderTab({ ...riverProps, max_stream_order: 5, max_catchment_area: 3.690000057220459 });
  expect(screen.getByText('Stream order')).toBeTruthy();
  expect(screen.getByText('5')).toBeTruthy();
  expect(screen.getByText('Catchment area')).toBeTruthy();
  expect(screen.getByText('3.69 ha')).toBeTruthy();
});

it('reads the drainage from the boolean, not the enum, when both are present', () => {
  renderTab({ ...riverProps, on_drainage_line: true, wbDrainage: 'offDrainage' });
  expect(screen.getByText('On the drainage line')).toBeTruthy();
  expect(screen.queryByText('Off the drainage line')).toBeNull();
});

it('reads a false drainage flag as off the line, rather than as missing', () => {
  renderTab({ ...riverProps, on_drainage_line: false, wbDrainage: null });
  expect(screen.getByText('Off the drainage line')).toBeTruthy();
});

it('falls back to the drainage enum when the flag is absent', () => {
  renderTab({ ...riverProps, on_drainage_line: 'NA', wbDrainage: 'onDrainage' });
  expect(screen.getByText('On the drainage line')).toBeTruthy();
});

it('keeps a stream order of zero rather than treating it as missing', () => {
  renderTab({ ...riverProps, max_stream_order: 0 });
  expect(screen.getByText('Stream order')).toBeTruthy();
  expect(screen.getByText('0')).toBeTruthy();
});

it('drops the hydrology rows when the record has no numbers for them', () => {
  renderTab({ ...riverProps, max_stream_order: 'NA', max_catchment_area: 'NA' });
  expect(screen.queryByText('Stream order')).toBeNull();
  expect(screen.queryByText('Catchment area')).toBeNull();
});

it('rounds a large catchment area and keeps it readable', () => {
  renderTab({ ...riverProps, max_catchment_area: 1324.4712 });
  expect(screen.getByText('1,324 ha')).toBeTruthy();
});

it('makes large village and MWS lists searchable when exceeding SEARCH_THRESHOLD (4)', () => {
  jest.useFakeTimers();
  try {
    renderTab({
      ...riverProps,
      intersecting_villages: JSON.stringify([
        'Goasol',
        'Sugapahari',
        'Chakai',
        'Bhurkunda',
        'Ratanpur',
      ]),
      mws_uid_list: '12_1|12_2|12_3|12_4|12_5',
    });

    const villageSearch = screen.getByPlaceholderText('Find among 5 villages');
    expect(villageSearch).toBeTruthy();
    expect(screen.getByPlaceholderText('Find among 5 micro-watersheds')).toBeTruthy();

    fireEvent.change(villageSearch, { target: { value: 'Sugapahri' } });
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(screen.getByText('Sugapahari')).toBeTruthy();
    expect(screen.queryByText('Chakai')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});
