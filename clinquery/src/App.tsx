import { Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/layout/Layout";
import Overview from "./pages/Overview";
import Ingestion from "./pages/Ingestion";
import DataQuality from "./pages/DataQuality";
import ResearchQuery from "./pages/ResearchQuery";
import CohortBuilder from "./pages/CohortBuilder";
import Analytics from "./pages/Analytics";
import DataLineage from "./pages/DataLineage";
import ResearchReports from "./pages/ResearchReports";
import PrivacyCenter from "./pages/PrivacyCenter";
import DataDictionary from "./pages/DataDictionary";
import AuditLogs from "./pages/AuditLogs";
import Settings from "./pages/Settings";
import { WorkspaceProvider } from "./state/WorkspaceContext";

export default function App() {
  return (
    <WorkspaceProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Overview />} />
          <Route path="/ingestion" element={<Ingestion />} />
          <Route path="/quality" element={<DataQuality />} />
          <Route path="/query" element={<ResearchQuery />} />
          <Route path="/cohorts" element={<CohortBuilder />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/lineage" element={<DataLineage />} />
          <Route path="/reports" element={<ResearchReports />} />
          <Route path="/privacy" element={<PrivacyCenter />} />
          <Route path="/security" element={<PrivacyCenter />} />
          <Route path="/dictionary" element={<DataDictionary />} />
          <Route path="/audit" element={<AuditLogs />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  );
}
