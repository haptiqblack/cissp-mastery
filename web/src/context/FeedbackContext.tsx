import React, { createContext, useCallback, useContext, useState } from 'react';
import { FeedbackModal } from '../components/FeedbackModal';
import type { FeedbackCategory, FeedbackEntityType } from '../lib/api';

export interface FeedbackPreset {
  category?: FeedbackCategory;
  title?: string;
  entityType?: FeedbackEntityType | null;
  entitySlug?: string | null;
  entityLabel?: string | null;
}

interface FeedbackContextValue {
  isOpen: boolean;
  preset: FeedbackPreset | null;
  openFeedback: (preset?: FeedbackPreset) => void;
  closeFeedback: () => void;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [preset, setPreset] = useState<FeedbackPreset | null>(null);

  const openFeedback = useCallback((nextPreset?: FeedbackPreset) => {
    setPreset(nextPreset ?? null);
    setIsOpen(true);
  }, []);

  const closeFeedback = useCallback(() => {
    setIsOpen(false);
  }, []);

  return (
    <FeedbackContext.Provider value={{ isOpen, preset, openFeedback, closeFeedback }}>
      {children}
      <FeedbackModal open={isOpen} preset={preset} onClose={closeFeedback} />
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackContextValue {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider');
  return ctx;
}
