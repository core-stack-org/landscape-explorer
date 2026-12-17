import DetailHost from './DetailHost';
import { hasAnyHit } from './tabRules';
import MwsTab from './tabs/MwsTab';
import VillageTab from './tabs/VillageTab';
import VillageListPanel from './tabs/VillageListPanel';
import WaterbodyTab from './tabs/WaterbodyTab';
import FarmDetailsPanel from '../farmDetails/FarmDetailsPanel';
import PlanCard from './cards/PlanCard';
import StewardCard from './cards/StewardCard';

// Layout shell. Shows ScopePanel when no hit exists, otherwise the detail area.
// Every value arrives as a prop; this component reads no Recoil state itself,
// so it can be rendered and tested with plain data.
export default function RightSidebar({
  hits,
  activeTab,
  onSelectTab,
  onBack,
  layersOn,
  onEnableLayer,
  scope,
  mws,
  village,
  villageList,
  waterbodyPanel,
  farm,
  ctx,
}) {
  const anyHit = hasAnyHit(hits);
  if (!anyHit) return <div className="flex flex-col gap-2">{scope}</div>;

  // Which MWS the panel is about is resolved by the parent (panelMwsUid): it
  // is not always the last one clicked, because clicking an already-selected
  // MWS deselects it while still registering as a hit on it. The raw hit is
  // only a fallback for callers that do not pass one.
  const mwsUid = mws?.uid ?? hits.mws?.uid;
  const placeName = mwsUid ? `Micro-watershed ${mwsUid}` : 'Selected location';

  const renderBody = (type) => {
    if (type === 'mws' && hits.mws) return <MwsTab {...mws} uid={mwsUid} />;
    if (type === 'village') {
      if (hits.village) return <VillageTab {...village} />;
      return <VillageListPanel {...villageList} />;
    }
    if (type === 'farm' && hits.farm) {
      return (
        <FarmDetailsPanel
          {...farm}
          farmId={hits.farm.farmId}
          frequency={hits.farm.properties?.frequency}
          intensity={hits.farm.properties?.intensity}
        />
      );
    }
    if (type === 'waterbody' && hits.waterbody) {
      const wb = hits.waterbody;
      return (
        <WaterbodyTab
          {...waterbodyPanel}
          waterbody={{ id: wb.id, properties: wb.properties, dashboardUrl: ctx.waterbodyUrl?.(wb.id) }}
        />
      );
    }
    return null;
  };

  const cards = (
    <>
      {hits.plan && <PlanCard plan={hits.plan.data} ctx={ctx} />}
      {hits.steward && <StewardCard steward={hits.steward.data} ctx={ctx} />}
    </>
  );

  return (
    <div className="flex flex-col gap-2">
      <DetailHost
        hits={hits}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onBack={onBack}
        layersOn={layersOn}
        onEnableLayer={onEnableLayer}
        renderBody={renderBody}
        placeName={placeName}
        mwsId={mwsUid}
        cards={cards}
      />
    </div>
  );
}
