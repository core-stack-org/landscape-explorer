import { render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import AnalyzePanel from './AnalyzePanel';
import { analyzeSessionsAtom } from '../atoms';
import { checkHealth, createSession } from '../../../actions/askCoreStack';

// Opening the panel now calls the service by itself, so the client is stubbed:
// `checkHealth` never settles, which parks every auto-started run on the
// loading screen instead of letting it reach the network.
jest.mock('../../../actions/askCoreStack', () => ({
  checkHealth: jest.fn(() => new Promise(() => {})),
  createSession: jest.fn(() => new Promise(() => {})),
  getSession: jest.fn(() => new Promise(() => {})),
  postFollowUps: jest.fn(() => new Promise(() => {})),
}));

beforeEach(() => jest.clearAllMocks());

// Trimmed from API.md's example Analysis for micro-watershed 12_313813.
const analysis = {
  intro_note: 'A micro-watershed of 1,324 ha with a mix of groundwater-irrigated farming.',
  mws: { area_ha: 1324.47, area_km2: 13.2, n_villages: 4 },
  stress_groups: [{
    id: 'agriculture.water_security',
    label: 'Water security issues',
    confidence: 0.788,
    band: 'likely',
    pattern_ids: ['groundwater.over_extraction', 'drought.kharif_drought'],
  }],
  patterns: [
    {
      id: 'groundwater.over_extraction',
      label: 'Groundwater over-extraction',
      status: 'triggered',
      intensity: 48,
      severity: 'moderate',
      confidence: 0.744,
      band: 'likely',
      public_note: 'Groundwater is being pumped faster than it is recharged.',
      question_ids: ['sys_rabi_source'],
      intervention_ids: ['water_budgeting'],
      scheme_ids: ['mgnrega_nrm'],
    },
    {
      id: 'drought.kharif_drought',
      label: 'Kharif drought',
      status: 'not triggered',
      intensity: null,
      severity: null,
      confidence: 0.2,
      band: 'unlikely',
      public_note: null,
      question_ids: [],
      intervention_ids: [],
      scheme_ids: [],
    },
  ],
  questions: [{
    id: 'sys_rabi_source',
    kind: 'system',
    text: 'Where does most of the water for rabi and summer crops come from?',
    options: [
      { id: 'canal', label: 'Canal' },
      { id: 'bore', label: 'Borewells, tubewells or dug wells' },
    ],
    priority: 'must',
    pattern_ids: ['groundwater.over_extraction'],
    answered_option_id: null,
  }],
  interventions: [{
    id: 'water_budgeting',
    name: 'Village crop-water budgeting and water security plans',
    category: 'governance',
    fit: 'suited',
    what: 'The village estimates water available from rain, surface storage and groundwater.',
    where: 'Village or micro-watershed',
    caution: null,
    pattern_ids: ['groundwater.over_extraction'],
    scheme_ids: ['mgnrega_nrm'],
  }],
  schemes: [{
    id: 'mgnrega_nrm',
    name: 'VB-G RAM G - natural resource management works',
    level: 'central',
    status: 'In force since 1 July 2026',
    caution: null,
    pattern_ids: ['groundwater.over_extraction'],
  }],
  commons_connect: null,
  context: { rainfall: 'Moist sub-humid / humid (>= 1300 mm)', aquifer: 'Alluvium' },
  versions: { library: '0.5.5', knowledge: '0.5.5' },
  llm_opinion: {
    independent_assessment: 'Groundwater storage change was **negative** in all years.',
    seft_review: "Overall, SEFT's verdicts align well with the data.",
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    prompt: 'opinion-1',
  },
  llm_opinion_available: true,
  llm_opinion_error: null,
};

const scope = { state: 'Jharkhand', district: 'Godda', block: 'Basantrai' };

function renderPanel(session, { kind = 'mws', entityId = '12_313813' } = {}) {
  return render(
    <RecoilRoot initializeState={({ set }) => session && set(analyzeSessionsAtom, { [`${kind}:${entityId}`]: session })}>
      <AnalyzePanel kind={kind} entityId={entityId} scope={scope} />
    </RecoilRoot>,
  );
}

it('runs the analysis as soon as the view opens, with no button to press', () => {
  renderPanel(null);
  expect(checkHealth).toHaveBeenCalled();
  expect(screen.queryByText('Analyze this Micro-watershed')).toBeNull();
  expect(screen.getByText('Reaching the analysis service')).toBeTruthy();
});

it('never asks for an LLM opinion, which the chat now covers instead', () => {
  renderPanel(null);
  expect(screen.queryByText('Include an LLM opinion')).toBeNull();
});

it('asks for a tehsil rather than running without one', () => {
  render(
    <RecoilRoot>
      <AnalyzePanel kind="mws" entityId="12_313813" scope={{}} />
    </RecoilRoot>,
  );
  expect(screen.getByText(/Pick a state, district and tehsil first/)).toBeTruthy();
  expect(checkHealth).not.toHaveBeenCalled();
  expect(createSession).not.toHaveBeenCalled();
});

it('shows which step is running while the session prepares', () => {
  renderPanel({ phase: 'preparing', startedAt: Date.now() });
  expect(screen.getByText("Preparing this block's data")).toBeTruthy();
});

it('offers Try again when the run failed', () => {
  renderPanel({ phase: 'failed', error: 'The download failed' });
  expect(screen.getByText('The download failed')).toBeTruthy();
  expect(screen.getByText('Try again')).toBeTruthy();
});

it('renders the analysis: stresses, questions, interventions and schemes', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis, turns: [] });

  expect(screen.getByText(/A micro-watershed of 1,324 ha/)).toBeTruthy();
  expect(screen.getByText('Water security issues')).toBeTruthy();
  expect(screen.getByText('1 of 2 checks triggered')).toBeTruthy();
  expect(screen.getByText(/Where does most of the water for rabi/)).toBeTruthy();
  expect(screen.getByText('Village crop-water budgeting and water security plans')).toBeTruthy();
  expect(screen.getByText('VB-G RAM G - natural resource management works')).toBeTruthy();
  // Ask CoRE Stack is held back: the bar names it but offers no way in.
  expect(screen.getByText('Ask CoRE Stack')).toBeTruthy();
  expect(screen.getByText('Coming soon.')).toBeTruthy();
  // Nothing is submittable until an answer is picked.
  expect(screen.getByText('Pick an answer to re-run')).toBeTruthy();
  expect(screen.getByText('Run again')).toBeTruthy();
});

it('renders no opinion section, even when the response still carries one', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis, turns: [] });

  expect(screen.queryByText('LLM opinion')).toBeNull();
  expect(screen.queryByText('Does the AI agree with the rules?')).toBeNull();
  expect(screen.queryByText(/A second opinion on the CoRE Stack landscape diagnosis/)).toBeNull();
});

// Trimmed from the live response for waterbody 4328051. A waterbody session
// comes back with stress_groups empty and the patterns flat, has no severity on
// them, and cannot take free-text questions.
const waterbodyAnalysis = {
  intro_note: 'A village pond of 1 ha that held water in 7 of the 9 years.',
  mws: null,
  waterbody: {
    type: 'village_pond',
    type_label: 'Village pond',
    type_description: 'Off the drainage network, 0.5 ha or more: community ponds fed by local runoff.',
    status: 'regular',
    area_ha: 1.029485109659182,
    home_mws: '12_317253',
    villages: ['Khasdighi'],
    lat: 24.90797,
    lon: 87.17249,
    roles: { role_irrigation: 0.404, role_drought_protection: 0.5, role_fishery: 0, role_livestock: 0, role_recharge_domestic: 0.3 },
  },
  village: null,
  stress_groups: [],
  patterns: [
    {
      id: 'wb.sudden_loss',
      label: 'Stopped holding water',
      status: 'triggered',
      intensity: 75,
      severity: null,
      confidence: 0.76,
      band: 'likely',
      public_note: 'This waterbody used to fill well but has held little or no water in the last two years.',
      question_ids: ['wbq_inlet'],
      intervention_ids: ['bund_sluice_repair'],
      scheme_ids: ['amrit_sarovar'],
    },
    {
      id: 'wb.poor_retention',
      label: 'Poor retention',
      status: 'not triggered',
      intensity: 0,
      severity: null,
      confidence: 0.22,
      band: 'unlikely',
      public_note: null,
      question_ids: [],
      intervention_ids: [],
      scheme_ids: [],
    },
  ],
  questions: [{
    id: 'wbt_inflow',
    kind: 'type',
    text: 'In the monsoon, where does most of its water come from?',
    options: [{ id: 'stream', label: 'A stream or nala flows into it' }, { id: 'runoff', label: 'Rain running off the surrounding fields' }],
    priority: 'must',
    pattern_ids: [],
    answered_option_id: null,
  }],
  interventions: [{
    id: 'bund_sluice_repair',
    name: 'Repairing bunds, sluices and waste weirs',
    category: 'waterbody',
    fit: 'possible',
    what: 'Strengthening and raising tank bunds.',
    where: 'Tank and pond structures',
    caution: null,
    pattern_ids: ['wb.sudden_loss'],
    scheme_ids: ['amrit_sarovar'],
  }],
  schemes: [{
    id: 'amrit_sarovar',
    name: 'Mission Amrit Sarovar (Phase II)',
    level: 'central',
    status: 'Phase II under way',
    caution: null,
    pattern_ids: ['wb.sudden_loss'],
  }],
  commons_connect: null,
  context: { rainfall: 'Moist sub-humid / humid (>= 1300 mm)', aquifer: 'Alluvium' },
  versions: { library: '0.5.5', knowledge: '0.5.5' },
  llm_opinion: null,
  llm_opinion_available: false,
  llm_opinion_error: null,
};

const asWaterbody = { kind: 'waterbody', entityId: '4328051' };

it('auto-runs a waterbody under its own wording', () => {
  renderPanel(null, asWaterbody);
  expect(checkHealth).toHaveBeenCalled();
  expect(screen.getByText('Running the rules for this waterbody')).toBeTruthy();
});

it('renders a waterbody analysis, whose patterns arrive flat with no stress groups', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis: waterbodyAnalysis }, asWaterbody);

  expect(screen.getByText('Village pond')).toBeTruthy();
  expect(screen.getByText('in micro-watershed 12_317253')).toBeTruthy();
  expect(screen.getByText('Khasdighi')).toBeTruthy();
  // Triggered patterns are shown directly, with the band in place of a severity.
  expect(screen.getByText('Stopped holding water')).toBeTruthy();
  expect(screen.getByText('Likely')).toBeTruthy();
  expect(screen.getByText(/1 further check was run and not found: Poor retention/)).toBeTruthy();
  // Roles: only the ones above zero.
  expect(screen.getByText('Drought protection · 50%')).toBeTruthy();
  expect(screen.queryByText(/Fishery/)).toBeNull();
  // The context variables sit under their own label, below the roles.
  expect(screen.getByText('Context')).toBeTruthy();
  expect(screen.getByText('Rainfall:')).toBeTruthy();
  expect(screen.getByText('Alluvium')).toBeTruthy();
  // Type questions warn that the rest of the list can change.
  expect(screen.getByText(/Saying what this waterbody is can change the rest of the list/)).toBeTruthy();
  // Its only intervention is a "possible" fit, so "What can be done" has nothing
  // to offer and hides. The stress card still names it under "What helps".
  expect(screen.queryByText('What can be done')).toBeNull();
  expect(screen.getByText('Repairing bunds, sluices and waste weirs')).toBeTruthy();
});

it('offers no Ask CoRE Stack for a waterbody, which it could never answer questions about', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis: waterbodyAnalysis }, asWaterbody);
  expect(screen.queryByText('Ask CoRE Stack')).toBeNull();
});

// Trimmed from the live response for village 404344. A village session has no
// patterns, questions, interventions or schemes at all: everything it reports
// is under analysis.village, and its stresses belong to the micro-watersheds
// it spans.
const villageAnalysis = {
  intro_note: 'Madhiamunda (Anugul tehsil, about 228 ha) spans 3 micro-watersheds.',
  mws: null,
  waterbody: null,
  village: {
    name: 'Madhiamunda',
    area_ha: 228.1,
    population: 13,
    st_population: 0,
    sc_population: 13,
    literacy_rate: 76.92,
    livestock: { all_livestock_total: 18, cattle_total: 4, buffalo_total: 0, sheep_total: 0, goat_total: 14, pig_total: 0 },
    development: {
      groups: [
        {
          label: 'Health, water and sanitation',
          themes: [
            { id: 'maternal_child_health', label: 'Maternal and child health', rating: 'medium' },
            { id: 'water_sanitation', label: 'Water and sanitation', rating: 'low' },
          ],
        },
      ],
      gaps: ['Water and sanitation', 'Social protection'],
      n_themes: 21,
      households: [
        { label: 'Households', value: 5, share: null },
        { label: 'Kuccha houses', value: 5, share: 1 },
        { label: 'Piped water connection', value: 0, share: 0 },
      ],
      access: [
        { label: 'Primary to secondary school', km: 3.1, far: true, limit_km: 2 },
        { label: 'Health sub-centre or PHC', km: 2.8, far: false, limit_km: 5 },
        { label: 'Ration shop (PDS)', km: 36.2, far: true, limit_km: 3 },
      ],
      far: ['primary to secondary school (3 km)'],
    },
    mws: [
      {
        uid: '7_12268',
        tehsil: 'Anugul',
        share: 0.73,
        area_ha: 166.6,
        largest: true,
        intro_note: 'A micro-watershed of 1,662 ha with a mix of orchards, plantations and farm trees.',
        dominant_system: 'tree_crops',
        triggered_stresses: [
          { id: 'agriculture.water_security', label: 'Water security issues', intensity: 70.7 },
          { id: 'agriculture.land_soil', label: 'Land degradation and soil issues', intensity: 67.2 },
        ],
        error: null,
      },
      {
        uid: '7_18048',
        tehsil: 'Anugul',
        share: 0.14,
        area_ha: 31.9,
        largest: false,
        intro_note: 'A micro-watershed of 726 ha.',
        dominant_system: 'tree_crops',
        triggered_stresses: [{ id: 'agriculture.land_soil', label: 'Land degradation and soil issues', intensity: 64.7 }],
        error: null,
      },
    ],
    facilities: null,
    antyodaya: null,
  },
  stress_groups: [],
  patterns: [],
  questions: [],
  interventions: [],
  schemes: [],
  commons_connect: null,
  context: {},
  versions: { library: '0.5.5', knowledge: '0.5.5' },
  llm_opinion: null,
  llm_opinion_available: false,
  llm_opinion_error: null,
};

const asVillage = { kind: 'village', entityId: '404344' };

it('auto-runs a village under its own wording', () => {
  renderPanel(null, asVillage);
  expect(checkHealth).toHaveBeenCalled();
  expect(screen.getByText('Running the rules for this village')).toBeTruthy();
});

it('renders a village analysis from its own fields: development, services and the micro-watersheds it spans', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis: villageAnalysis }, asVillage);

  expect(screen.getByText(/Madhiamunda \(Anugul tehsil/)).toBeTruthy();
  // Stresses are rolled up across the micro-watersheds, with how many they cover.
  expect(screen.getByText('Micro-watersheds it spans')).toBeTruthy();
  expect(screen.getByText('Land degradation and soil issues')).toBeTruthy();
  expect(screen.getByText('· in 2 of 2')).toBeTruthy();
  expect(screen.getByText('Most of the village')).toBeTruthy();
  // Development: the low-rated themes are called out.
  expect(screen.getByText(/2 of 21 themes are rated low/)).toBeTruthy();
  // Services further away than their limit are flagged.
  expect(screen.getByText('Distance to services')).toBeTruthy();
  expect(screen.getByText(/2 of 3 are further away than they should be/)).toBeTruthy();
  expect(screen.getByText('36.2 km')).toBeTruthy();
  expect(screen.getByText('Goats · 14')).toBeTruthy();
});

it('shows neither the empty-stress message nor the chat for a village', () => {
  renderPanel({ phase: 'ready', sessionId: 'abc', analysis: villageAnalysis }, asVillage);
  expect(screen.queryByText(/The rules found no stress here/)).toBeNull();
  expect(screen.queryByText('Ask CoRE Stack')).toBeNull();
  expect(screen.queryByText('Questions')).toBeNull();
});
