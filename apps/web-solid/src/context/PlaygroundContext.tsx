import { createContext, createSignal, useContext, ParentComponent } from "solid-js";

export type Strategy = "context" | "zustand" | "query";
export type ApiStrategy = "REST" | "TRPC" | "GRAPHQL";

interface PlaygroundContextType {
  strategy: () => Strategy;
  setStrategy: (s: Strategy) => void;
  apiStrategy: () => ApiStrategy;
  setApiStrategy: (s: ApiStrategy) => void;
}

const PlaygroundContext = createContext<PlaygroundContextType>();

export const PlaygroundProvider: ParentComponent = (props) => {
  const [strategy, setStrategy] = createSignal<Strategy>("context");
  const [apiStrategy, setApiStrategy] = createSignal<ApiStrategy>("REST");

  return (
    <PlaygroundContext.Provider 
      value={{ 
        strategy, 
        setStrategy, 
        apiStrategy, 
        setApiStrategy 
      }}
    >
      {props.children}
    </PlaygroundContext.Provider>
  );
};

export function usePlayground() {
  const context = useContext(PlaygroundContext);
  if (!context) throw new Error("usePlayground must be used within a PlaygroundProvider");
  return context;
}
