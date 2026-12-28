import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../services/api";
import type { AuditResponse, FileStat, QueryResult } from "../types";

type WorkspaceState = {
  picked: File[];
  setPicked: (files: File[]) => void;
  result?: FileStat[];
  setResult: (rows?: FileStat[]) => void;
  lastProcessedAt?: string;
  setLastProcessedAt: (value?: string) => void;
  queryResult?: QueryResult;
  setQueryResult: (value?: QueryResult) => void;
  queryHistory: string[];
  addQueryHistory: (entry: string) => void;
  apiOnline?: boolean;
  databaseReady: boolean;
  audit?: AuditResponse;
  statusCheckedAt: string;
  statusError: string;
  refreshStatus: () => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceState | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [picked, setPicked] = useState<File[]>([]);
  const [result, setResult] = useState<FileStat[] | undefined>();
  const [lastProcessedAt, setLastProcessedAt] = useState<string | undefined>();
  const [queryResult, setQueryResult] = useState<QueryResult | undefined>();
  const [queryHistory, setQueryHistory] = useState<string[]>([]);
  const [apiOnline, setApiOnline] = useState<boolean | undefined>();
  const [databaseReady, setDatabaseReady] = useState(false);
  const [audit, setAudit] = useState<AuditResponse | undefined>();
  const [statusCheckedAt, setStatusCheckedAt] = useState("");
  const [statusError, setStatusError] = useState("");
  const inFlight = useRef(false);

  const addQueryHistory = useCallback((entry: string) => {
    setQueryHistory((prev) => [entry, ...prev]);
  }, []);

  const refreshStatus = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const health = await api.health();
      setApiOnline(health.status === "ok");
      setDatabaseReady(health.database_ready);
      setStatusError("");
      setStatusCheckedAt(new Date().toLocaleTimeString());
      if (health.database_ready) {
        try {
          setAudit(await api.audit());
        } catch {
          setAudit(undefined);
        }
      } else {
        setAudit(undefined);
      }
    } catch (e) {
      setApiOnline(false);
      setDatabaseReady(false);
      setAudit(undefined);
      setStatusError(e instanceof Error ? e.message : "Connection failed");
      setStatusCheckedAt(new Date().toLocaleTimeString());
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const value = useMemo(
    () => ({
      picked,
      setPicked,
      result,
      setResult,
      lastProcessedAt,
      setLastProcessedAt,
      queryResult,
      setQueryResult,
      queryHistory,
      addQueryHistory,
      apiOnline,
      databaseReady,
      audit,
      statusCheckedAt,
      statusError,
      refreshStatus,
    }),
    [picked, result, lastProcessedAt, queryResult, queryHistory, addQueryHistory, apiOnline, databaseReady, audit, statusCheckedAt, statusError, refreshStatus],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}
