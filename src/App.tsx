import { useEffect, useState } from 'react';
import { UserProfile } from '../shared/types/index.ts';
import { setAuthToken } from './lib/api.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { Workspace, WorkspaceTab } from './components/Workspace.tsx';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [preferredTab, setPreferredTab] = useState<WorkspaceTab>('overview');
  const [view, setView] = useState<'landing' | 'workspace'>('landing');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  function handleOpenWorkspace(tab?: string) {
    if (tab) {
      setPreferredTab(tab as WorkspaceTab);
    }
    if (user) {
      setView('workspace');
    } else {
      setShowAuthModal(true);
    }
  }

  function handleAuthenticated(authenticatedUser: UserProfile) {
    setUser(authenticatedUser);
    setShowAuthModal(false);
    setView('workspace');
  }

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setView('landing');
  }

  return (
    <>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {view === 'workspace' && user ? (
        <Workspace
          user={user}
          initialTab={preferredTab}
          quotaExceeded={quotaExceeded}
          onBackToLanding={() => setView('landing')}
          onSignOut={handleSignOut}
        />
      ) : (
        <LandingPage onOpenWorkspace={handleOpenWorkspace} />
      )}

      {showAuthModal && (
        <AuthModal
          onAuthenticated={handleAuthenticated}
          onClose={() => setShowAuthModal(false)}
        />
      )}
    </>
  );
}
