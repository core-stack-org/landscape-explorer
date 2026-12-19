import { render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import RightSidebar from './RightSidebar';

// The analyse panel calls the service as soon as it opens; stub the client so
// no run reaches the network.
jest.mock('../../actions/askCoreStack', () => ({
  checkHealth: jest.fn(() => new Promise(() => {})),
  createSession: jest.fn(() => new Promise(() => {})),
  getSession: jest.fn(() => new Promise(() => {})),
  postFollowUps: jest.fn(() => new Promise(() => {})),
  postDiagnose: jest.fn(() => new Promise(() => {})),
}));

// After selecting x then y and clicking x again to drop it, the map hit still
// names x while the one MWS left selected -- and shown -- is y. Everything the
// panel keys off must agree on y, or the Analyze run and the chat end up on
// different sessions (the chat then says "run the analysis first" about an
// analysis that is on screen).
const STALE_HIT = { mws: { uid: 'x' }, village: null, farm: null, waterbody: null, plan: null, steward: null };

function renderSidebar(mwsBundle) {
  return render(
    <RecoilRoot>
      <RightSidebar
        hits={STALE_HIT}
        activeTab="mws"
        onSelectTab={() => {}}
        onBack={() => {}}
        layersOn={{ mws: true, village: true, farm: false, waterbody: false, plan: false, steward: false }}
        onEnableLayer={() => {}}
        scope={null}
        mws={mwsBundle}
        village={{}}
        villageList={{ villages: [] }}
        waterbodyPanel={{}}
        farm={{}}
        ctx={{}}
      />
    </RecoilRoot>,
  );
}

const bundle = {
  uid: 'y',
  record: null,
  selectedMws: ['y'],
  intersectingVillages: [],
  appliedStressPatterns: [],
  view: 'overview',
  onSelectView: () => {},
  analyzeScope: { state: 'Jharkhand', district: 'Godda', block: 'Basantrai' },
  chatOpen: false,
  onOpenChat: () => {},
  onRemoveMws: () => {},
  onClearSelection: () => {},
  onReport: () => {},
  onViewSelection: () => {},
  onViewTable: () => {},
  buildVillageReportUrl: () => '',
};

it('names the selected MWS, not the one the last click landed on', () => {
  renderSidebar(bundle);
  expect(screen.getByText('Micro-watershed y')).toBeTruthy();
  expect(screen.queryByText('Micro-watershed x')).toBeNull();
});

it('falls back to the raw hit when the parent passes no uid', () => {
  renderSidebar({ ...bundle, uid: undefined });
  expect(screen.getByText('Micro-watershed x')).toBeTruthy();
});

it('renders compact and full LocationCodeBadge when entity coordinates are provided', () => {
  renderSidebar({
    ...bundle,
    locationCode: {
      latitude: 24.92,
      longitude: 86.22,
      entityType: 'mws',
      entityId: 'y',
      entityName: 'Micro-watershed y',
    },
  });
  expect(screen.getByTestId('location-code-badge-compact')).toBeTruthy();
  expect(screen.getByTestId('location-code-badge')).toBeTruthy();
});
