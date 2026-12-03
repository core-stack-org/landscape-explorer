import React, { useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import LandingNavbar from "../components/landing_navbar";
import Footer from "../components/footer";

function buildSupersetDashboardUrl(baseUrl, { orgId, orgName }) {
  if (!baseUrl) return null;

  try {
    const url = new URL(baseUrl);

    if (orgId) url.searchParams.set("org_id", orgId);
    if (orgName) {
      url.searchParams.set("org_name", orgName.replace(/\s+/g, "").toLowerCase());
    }

    return url.toString().replace(/\+/g, "%20");
  } catch (err) {
    console.error("Invalid Superset dashboard URL:", err);
    return baseUrl;
  }
}

const EmbedDashboard = () => {
  const { dashboardType } = useParams();
  const [searchParams] = useSearchParams();
  const orgId = searchParams.get("orgId") || "";
  const orgName = searchParams.get("orgName") || "";

  const DASHBOARD_URLS = {
    waterbody: process.env.REACT_APP_ORG_DASHBOARD_URL,
  };

  const baseUrl = DASHBOARD_URLS[dashboardType];

  const dashboardUrl = useMemo(
    () => buildSupersetDashboardUrl(baseUrl, { orgId, orgName }),
    [baseUrl, orgId, orgName]
  );

  if (!dashboardUrl) {
    return (
      <div className="p-10 text-red-500">
        Invalid dashboard type
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-white"
      style={{ colorScheme: "light" }}
    >
      {/* HEADER */}
      <LandingNavbar />

      {/* DASHBOARD */}
      <div
        className="flex-1 overflow-hidden bg-white"
        style={{ colorScheme: "light" }}
      >
        <iframe
          key={dashboardUrl}
          src={dashboardUrl}
          title={orgName ? `${orgName} - ${dashboardType}` : dashboardType}
          width="100%"
          height="100%"
          style={{
            border: "none",
            minHeight: "calc(100vh - 140px)",
            overflow: "hidden",
            colorScheme: "light",
            backgroundColor: "white",
          }}
          allowFullScreen
        />
      </div>

      {/* FOOTER */}
      <Footer />
    </div>
  );
};

export default EmbedDashboard;