import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { NativeTips } from "@/components/ui/native-tips";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { LazyMotion, MotionConfig } from "framer-motion";
import { useAppActivity } from "@/lib/app/appActivity";
import { AuthProvider } from "@/contexts/AuthContext";
import { shouldRetry } from "@/lib/data/apiRequest";
import { useUpdateNotice } from "@/hooks/useUpdateNotice";
import { ChangelogNotice } from "@/components/ChangelogNotice";
import { useAutoLocate } from "@/hooks/useAutoLocate";
import { cacheTimeMs, perfSettings } from "@/lib/settings/perfSettings";
import { retimeCachedQueries } from "@/lib/data/queryCacheTime";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

// Default retry is 3. An expired session would produce four doomed requests
// per query before surfacing anything.
const queryDefaults = { retry: shouldRetry, networkMode: "always", refetchOnReconnect: true } as const;
const mutations = { networkMode: "always" } as const;
const queryClient = new QueryClient({ defaultOptions: { queries: queryDefaults, mutations } });

// With "Free cached data" on, data no view is using is dropped after the
// chosen minutes instead of the default five. Each query keeps its own
// staleTime, so a view reopened in time still shows cached data without
// refetching.
let cacheTime: number | null = null;
const applyCacheTime = () => {
  const gcTime = cacheTimeMs(perfSettings.getState());
  if (gcTime === cacheTime) return;
  cacheTime = gcTime;
  queryClient.setDefaultOptions({ queries: { ...queryDefaults, gcTime }, mutations });
  retimeCachedQueries(queryClient, gcTime);
};
applyCacheTime();
perfSettings.subscribe(applyCacheTime);

// Animation features load in their own chunk after the first render; until
// then `m` components render in their final state.
const loadMotionFeatures = () => import("@/lib/motion/motionFeatures").then((mod) => mod.default);

const UpdateNotice = () => {
  useUpdateNotice();
  useAutoLocate();
  return null;
};

const Motion = ({ children }: { children: React.ReactNode }) => (
  <LazyMotion features={loadMotionFeatures}>
    <MotionConfig reducedMotion={useAppActivity().still ? "always" : "user"}>{children}</MotionConfig>
  </LazyMotion>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Motion>
          <NativeTips />
          <Toaster />
          <Sonner />
          <UpdateNotice />
          <ChangelogNotice />
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </Motion>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
