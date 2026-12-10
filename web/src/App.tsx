import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAppContext } from './context/AuthContext';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExamHubPage } from './pages/ExamHubPage';
import { ExamRunnerPage } from './pages/ExamRunnerPage';
import { FlashcardsPage } from './pages/FlashcardsPage';
import { LearnPage } from './pages/LearnPage';
import { LessonReaderPage } from './pages/LessonReaderPage';
import { SettingsPage } from './pages/SettingsPage';

function AppRoutes() {
  const { auth } = useAppContext();

  if (!auth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Connecting to CISSP Mastery...
      </div>
    );
  }

  if (auth.authEnabled && !auth.authenticated) {
    return <AuthPage />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/learn" element={<LearnPage />} />
        <Route path="/learn/:slug" element={<LessonReaderPage />} />
        <Route path="/flashcards" element={<FlashcardsPage />} />
        <Route path="/exams" element={<ExamHubPage />} />
        <Route path="/exams/:id" element={<ExamRunnerPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
