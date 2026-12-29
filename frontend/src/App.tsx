import { useCallback, useMemo, useState } from "react";
import { useAuth } from "./context/AuthContext";
import type { TabId } from "./types";
import { AppShell } from "./components/AppShell";
import { SplashPage } from "./pages/SplashPage";
import { AuthPage } from "./pages/AuthPage";
import { HomePage } from "./pages/HomePage";
import { PaymentPage } from "./pages/PaymentPage";
import { WalletPage } from "./pages/WalletPage";
import { StatsPage } from "./pages/StatsPage";
import { MyPage, type MyPageProps } from "./pages/MyPage";

type MyInitialSection = MyPageProps["initialSection"];

const VALID_MY_SECTIONS = new Set<NonNullable<MyInitialSection>>([
  "main",
  "messages",
  "pin",
  "points",
  "support",
  "tutorial",
]);

function readInviteCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref") || params.get("invite") || "";
    return ref.trim().toUpperCase();
  } catch {
    return "";
  }
}

export function App() {
  const { user, loading } = useAuth();

  const [splashDone, setSplashDone] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [paymentAction, setPaymentAction] = useState<"deposit" | "payout" | null>(
    null
  );
  const [mySection, setMySection] = useState<MyInitialSection>(null);

  const initialInviteCode = useMemo(() => readInviteCodeFromUrl(), []);

  const handleNavigate = useCallback((tab: TabId, section?: string) => {
    setActiveTab(tab);

    if (tab === "payment") {
      if (section === "deposit" || section === "payout") {
        setPaymentAction(section);
      } else {
        setPaymentAction(null);
      }
    } else if (tab === "my") {
      if (
        section &&
        VALID_MY_SECTIONS.has(section as NonNullable<MyInitialSection>)
      ) {
        setMySection(section as NonNullable<MyInitialSection>);
      } else {
        setMySection("main");
      }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleTabChange = useCallback((tab: TabId) => {
    setActiveTab(tab);
    if (tab !== "payment") {
      setPaymentAction(null);
    }
    if (tab === "my") {
      setMySection("main");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  if (!splashDone) {
    return <SplashPage onDone={() => setSplashDone(true)} durationMs={750} />;
  }

  if (loading) {
    return <SplashPage />;
  }

  if (!user) {
    return (
      <AuthPage
        initialInviteCode={initialInviteCode || undefined}
        onSuccess={() => setActiveTab("home")}
      />
    );
  }

  return (
    <AppShell activeTab={activeTab} onTabChange={handleTabChange}>
      {activeTab === "home" && <HomePage onNavigate={handleNavigate} />}
      {activeTab === "payment" && (
        <PaymentPage
          initialAction={paymentAction}
          onActionConsumed={() => setPaymentAction(null)}
        />
      )}
      {activeTab === "wallet" && <WalletPage onNavigate={handleNavigate} />}
      {activeTab === "stats" && <StatsPage />}
      {activeTab === "my" && (
        <MyPage
          initialSection={mySection}
          onSectionConsumed={() => setMySection(null)}
        />
      )}
    </AppShell>
  );
}

export default App;
