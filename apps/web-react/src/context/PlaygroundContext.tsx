import { createContext, useContext, useState, ReactNode } from "react";
import { ApiStrategy } from "../lib/api";

export type Strategy = "context" | "zustand" | "query";

interface PlaygroundContextType {
  strategy: Strategy;
  setStrategy: (strategy: Strategy) => void;
  apiStrategy: ApiStrategy;
  setApiStrategy: (strategy: ApiStrategy) => void;
}

const PlaygroundContext = createContext<PlaygroundContextType | undefined>(undefined);

export function PlaygroundProvider({ children }: { children: ReactNode }) {
  const [strategy, setStrategy] = useState<Strategy>("context");
  const [apiStrategy, setApiStrategy] = useState<ApiStrategy>("REST");

  return (
    <PlaygroundContext.Provider value={{ strategy, setStrategy, apiStrategy, setApiStrategy }}>
      {children}
    </PlaygroundContext.Provider>
  );
}

export function usePlayground() {
  const context = useContext(PlaygroundContext);
  if (context === undefined) {
    throw new Error("usePlayground must be used within a PlaygroundProvider");
  }
  return context;
}

