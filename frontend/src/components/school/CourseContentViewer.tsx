import React, { useMemo, useState, useEffect, useRef, useDeferredValue, memo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
 import { Play, FileText, Link as LinkIcon, Check, Folder, Loader2, Clock, Star, ChevronDown, ChevronUp, GraduationCap, Award, ChevronLeft, ChevronRight, Search, Circle, CircleCheck, AlertCircle, XCircle, Plus, X, Maximize2, Minimize2 } from 'lucide-react';
import { progressService } from '@/services/progressService';
import { useToast } from '@/hooks/use-toast';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import commentsService from '@/services/commentsService';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Separator } from '@/components/ui/separator';
import { generateCertificatePdf } from '@/lib/certificates/generateCertificatePdf';
import { QuizGradeDetail } from './components/QuizGradeDetail';
import { useAnalytics } from '@/hooks/useAnalytics';
import { CustomVideoPlayer } from '@/components/common/CustomVideoPlayer';
import { resolveEadControlPlayUrl } from './components/CourseActivityItem';
import { getTenantApiUrl, getVersionApi } from '@/lib/qlib';
import { extractAccessExpiredError } from '@/lib/enrollmentAccess';
import { getCertificateEligibility } from '@/lib/certificateEligibility';

/**
 * VideoDescriptionToggle
 * pt-BR: Componente que mantém a descrição de vídeo oculta por padrão e
 *        permite ao usuário alternar sua visualização.
 * en-US: Component that keeps video description hidden by default and lets
 *        the user toggle its visibility.
 */
/**
 * VideoDescriptionToggle (memoized)
 * pt-BR: Componente memoizado para evitar re-render quando `html` não muda.
 * en-US: Memoized component to avoid re-render when `html` does not change.
 */
function VideoDescriptionToggleBase({ html }: { html: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <Button variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
        {open ? 'Ocultar descrição' : 'Mostrar descrição'}
      </Button>
      {open && (
        <div
          className="prose prose-sm max-w-none text-muted-foreground mt-2"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}
const VideoDescriptionToggle = memo(VideoDescriptionToggleBase);

/**
 * StarRating
 * pt-BR: Componente simples de avaliação por estrelas (1 a 5).
 * en-US: Simple star rating component (1 to 5).
 */
function StarRating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(n);
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className="p-0" onClick={() => set(n)} aria-label={`Rate ${n}`}>
          <Star className={`h-4 w-4 ${n <= value ? 'text-amber-500 fill-amber-500' : 'text-muted-foreground'}`} />
        </button>
      ))}
    </div>
  );
}

/**
 * QuizViewer
 * pt-BR: Componente para exibir e processar o quiz para o aluno.
 * en-US: Component to display and process the quiz for the student.
 */
interface QuizViewerProps {
  activity: any;
  onComplete: (score: number) => void;
  initialState?: any;
  onProgressUpdate?: (state: any) => void;
}

function QuizViewer({
  activity,
  onComplete,
  initialState,
  onProgressUpdate
}: QuizViewerProps) {
  const [currentStep, setCurrentStep] = useState<'intro' | 'playing' | 'result'>('intro');
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, any>>({});
  const [showFeedback, setShowFeedback] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [loadedQuestions, setLoadedQuestions] = useState<any[]>(() => (activity?.quiz_questions || []));
  const [loadingQuestions, setLoadingQuestions] = useState<boolean>(false);

  // Carregamento Lazy de questões se a prova for extensa (> 100)
  useEffect(() => {
    const actId = activity?.id ?? activity?.activity_id;
    if (actId && (activity?.has_lazy_questions || (!activity?.quiz_questions?.length && (activity?.questions_count ?? 0) > 0))) {
      setLoadingQuestions(true);
      fetch(`${getTenantApiUrl()}${getVersionApi()}/activities/${actId}/questions`, {
        headers: {
          'Accept': 'application/json',
          ...(localStorage.getItem('token') ? { 'Authorization': `Bearer ${localStorage.getItem('token')}` } : {})
        }
      })
      .then(res => res.json())
      .then(res => {
        if (Array.isArray(res?.data)) {
          setLoadedQuestions(res.data);
          activity.quiz_questions = res.data;
          activity.has_lazy_questions = false;
        }
      })
      .catch(err => {
        console.error('Erro ao carregar questões lazy do quiz:', err);
      })
      .finally(() => {
        setLoadingQuestions(false);
      });
    } else if (activity?.quiz_questions) {
      setLoadedQuestions(activity.quiz_questions);
    }
  }, [activity?.id, activity?.activity_id]);

  const questions = loadedQuestions;
  const config = activity?.quiz_config || {};
  const currentQuestion = questions[currentQuestionIdx];

  // Restore state on mount
  useEffect(() => {
    if (initialState) {
        if (initialState.answers) setAnswers(initialState.answers);
        if (typeof initialState.currentQuestionIdx === 'number') setCurrentQuestionIdx(initialState.currentQuestionIdx);
        if (typeof initialState.timeRemaining === 'number') setTimeRemaining(initialState.timeRemaining);
        
        // If we have progress, jump to playing
        if (initialState.answers && Object.keys(initialState.answers).length > 0) {
            setCurrentStep('playing');
        }
    }
  }, [initialState]);

  // Refs for auto-saving on exit
  const stateRef = useRef({ answers, currentQuestionIdx, timeRemaining });
  useEffect(() => {
    stateRef.current = { answers, currentQuestionIdx, timeRemaining };
  }, [answers, currentQuestionIdx, timeRemaining]);

  // LocalStorage key helper
  const getStorageKey = () => `quiz_temp_${activity?.id}_${activity?._moduleIndex}`;

  // Restore state on mount (Merge initialState + LocalStorage if needed)
  useEffect(() => {
    let restoredTimer = null;
    try {
        const local = localStorage.getItem(getStorageKey());
        if (local) {
            const parsed = JSON.parse(local);
            if (parsed && typeof parsed.timeRemaining === 'number') {
                restoredTimer = parsed.timeRemaining;
            }
        }
    } catch {}

    if (initialState) {
        let savedAnswers = {};
        if (initialState.answers) {
            savedAnswers = initialState.answers;
            setAnswers(savedAnswers);
        }
        
        // Calculate correct resume index: skip answered questions
        let resumeIdx = typeof initialState.currentQuestionIdx === 'number' ? initialState.currentQuestionIdx : 0;
        
        // If the saved index is already answered, move forward
        // This handles the case where we saved on "Next" (saving current answered q) but didn't save the new index yet.
        while (resumeIdx < questions.length && (savedAnswers as any)[questions[resumeIdx]?.id || resumeIdx]) {
            resumeIdx++;
        }
        // Ensure we don't go out of bounds (though if all answered, maybe we should show result? For now stay at last)
        if (resumeIdx >= questions.length && questions.length > 0) {
             resumeIdx = questions.length - 1;
             // If completely finished, maybe we should be in result? 
             // But the user might want to review or submit. 
             // For now, let's just cap at last question.
        }
        
        setCurrentQuestionIdx(resumeIdx);
        
        // Timer preference: saved DB time vs Restored Timer
        const dbTime = initialState.timeRemaining;
        if (typeof dbTime === 'number' && dbTime > 0) {
             setTimeRemaining(dbTime);
        } else if (restoredTimer !== null) {
             setTimeRemaining(restoredTimer);
        }

        // If we have progress, jump to playing
        if (Object.keys(savedAnswers).length > 0) {
            setCurrentStep('playing');
        }
    }
  }, [initialState]);

  // Save to DB helper
  const saveToDb = () => {
      if (onProgressUpdate) {
          onProgressUpdate({
              answers: stateRef.current.answers,
              currentQuestionIdx: stateRef.current.currentQuestionIdx,
              timeRemaining: stateRef.current.timeRemaining,
              timestamp: Date.now()
          });
      }
      // Also clear local storage if finished? No, only on complete.
  };

  // Timer Effect: Update State + LocalStorage
  useEffect(() => {
    if (currentStep === 'playing' && timeRemaining !== null) {
      if (timeRemaining <= 0) {
        handleNext(true); 
        return;
      }

      const timerId = setInterval(() => {
        setTimeRemaining((prev) => {
            const next = prev !== null ? prev - 1 : null;
            // Write to localStorage
            try {
               localStorage.setItem(getStorageKey(), JSON.stringify({ timeRemaining: next, timestamp: Date.now() }));
            } catch {}
            return next;
        });
      }, 1000);

      return () => clearInterval(timerId);
    }
  }, [currentStep, timeRemaining]);

  // Save on Unmount (Exit)
  useEffect(() => {
      return () => {
          // Only save if playing
          if (currentStep === 'playing') {
              saveToDb();
          }
      };
  }, [currentStep]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStart = () => {
    // If we have saved state, deciding to "Restart" should probably wipe it?
    // For now, let's assume Start means fresh start unless we already restored.
    // Ideally, if 'playing' was set by restore, we are already started.
    // If user clicks "Start Quiz" manually, it wipes state.
    setAnswers({});
    setCurrentQuestionIdx(0);
    setCurrentStep('playing');
    setShowFeedback(false);
    if (config.time_limit && config.time_limit > 0) {
        setTimeRemaining(config.time_limit * 60);
    } else {
        setTimeRemaining(null);
    }
  };

  const handleSelectOption = (questionId: number, optionId: number | string) => {
    if (showFeedback) return; // Prevent changing answer while showing feedback
    setAnswers((prev) => ({ ...prev, [questionId]: optionId }));
  };

  const calculateScore = () => {
    let correctCount = 0;
    questions.forEach((q, idx) => {
      const answer = answers[q.id || idx];
      if (q.tipo_pergunta === 'multipla_escolha') {
        const correctOpt = q.opcoes?.find((o: any) => o.correta === true || o.correta === 's');
        if (correctOpt && String(correctOpt.id) === String(answer)) {
          correctCount++;
        }
      } else if (q.tipo_pergunta === 'verdadeiro_falso') {
        if (String(q.resposta_correta) === String(answer)) {
          correctCount++;
        }
      }
    });
    return (correctCount / questions.length) * 100;
  };

  const handleNext = (forceFinish = false) => {
    // Flag logic starts below

    const isShowAnswersEnabled = config.show_answers === true || config.show_answers === 's' || config.show_answers === 'true' || config.show_answers === 1;
    // pt-BR: Nova flag para mostrar correção imediata
    // en-US: New flag for immediate correction
    const isCorrectionEnabled = config.mostrar_correcao === true;

    if (!forceFinish && (isShowAnswersEnabled || isCorrectionEnabled) && !showFeedback) {
      setShowFeedback(true);
      return;
    }

    // Verify answer (checkpoint) -> Save to DB
    saveToDb();

    setShowFeedback(false);
    if (!forceFinish && currentQuestionIdx < questions.length - 1) {
      setCurrentQuestionIdx(currentQuestionIdx + 1);
    } else {
      setCurrentStep('result');
      const score = calculateScore();
      onComplete(score);
      // Clear local storage on finish
      try { localStorage.removeItem(getStorageKey()); } catch {}
    }
  };


  if (loadingQuestions) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center space-y-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <h3 className="text-base font-semibold">Carregando questões da avaliação...</h3>
        <p className="text-xs text-muted-foreground">Otimizando a visualização de provas com muitas questões.</p>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-medium">Esta avaliação não possui perguntas.</h3>
      </div>
    );
  }

  if (currentStep === 'intro') {
    return (
      <div className="flex flex-col items-center justify-center py-4 md:py-10 text-center space-y-3 md:space-y-6 px-2">
        <div className="bg-primary/10 p-3 md:p-4 rounded-full">
          <FileText className="h-7 w-7 md:h-12 md:w-12 text-primary" />
        </div>
        <div>
          <h2 className="text-xl md:text-2xl font-bold">{activity.titulo || 'Prova / Avaliação'}</h2>
          <p className="text-muted-foreground mt-1.5 max-w-md text-xs md:text-sm">
            {activity.descricao || 'Responda às perguntas para testar seus conhecimentos e completar a atividade.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 md:gap-4 text-xs md:text-sm font-medium">
          <div className="flex items-center gap-1">
            <Badge variant="outline">{questions.length} Questões</Badge>
          </div>
          {config.min_score && (
            <div className="flex items-center gap-1">
              <Badge variant="outline">Mínimo: {config.min_score}%</Badge>
            </div>
          )}
          {config.time_limit > 0 && (
             <div className="flex items-center gap-1">
               <Badge variant="outline" className="gap-1">
                 <Clock className="h-3 w-3" /> {config.time_limit} min
               </Badge>
             </div>
          )}
        </div>
        <Button onClick={handleStart} size="lg" className="w-full max-w-xs h-11 md:h-12 text-base font-semibold shadow-md">
          Iniciar Avaliação
        </Button>
      </div>
    );
  }

  if (currentStep === 'result') {
    const score = calculateScore();
    const isPassed = score >= (Number(config.min_score) || 0);

    return (
      <div className="flex flex-col items-center justify-center py-8 text-center space-y-6 animate-in fade-in zoom-in duration-300">
        <div className={`p-4 rounded-full ${isPassed ? 'bg-green-100' : 'bg-red-100'}`}>
          {isPassed ? (
            <CircleCheck className="h-16 w-16 text-green-600" />
          ) : (
            <XCircle className="h-16 w-16 text-red-600" />
          )}
        </div>
        <div>
          <h2 className="text-3xl font-bold">{isPassed ? 'Parabéns!' : 'Não foi desta vez.'}</h2>
          <p className="text-muted-foreground mt-2">
            Você atingiu <strong>{Math.round(score)}%</strong> de aproveitamento.
          </p>
        </div>
        
        {!isPassed && (
          <p className="text-sm text-red-600 bg-red-50 px-4 py-2 rounded-lg border border-red-100">
            É necessário atingir pelo menos {config.min_score}% para ser aprovado.
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3 w-full max-w-sm">
          <Button onClick={handleStart} variant="outline" className="flex-1">
            Tentar Novamente
          </Button>
          {isPassed && (
            <Button onClick={() => window.location.reload()} className="flex-1">
              Continuar
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="py-4 space-y-6 max-w-3xl mx-auto">
      {/* Quiz Progress & Timer */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-xs font-medium text-muted-foreground">
          <span>Pergunta {currentQuestionIdx + 1} de {questions.length}</span>
          <div className="flex items-center gap-3">
             {timeRemaining !== null && (
               <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full ${timeRemaining < 60 ? 'bg-red-50 text-red-600 animate-pulse' : 'bg-muted/50 text-foreground'}`}>
                 <Clock className="h-3.5 w-3.5" />
                 <span className="font-mono text-sm">{formatTime(timeRemaining)}</span>
               </div>
             )}
             <span>{Math.round(((currentQuestionIdx) / questions.length) * 100)}%</span>
          </div>
        </div>
        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
          <div 
            className="h-full bg-primary transition-all duration-300" 
            style={{ width: `${((currentQuestionIdx + 1) / questions.length) * 100}%` }} 
          />
        </div>
      </div>

      {/* Correction Feedback Banner */}
      {showFeedback && config.mostrar_correcao === true && (
        <div className={`p-4 rounded-lg border flex items-start gap-3 animate-in fade-in slide-in-from-top-2 ${
           (() => {
             const answer = answers[currentQuestion.id || currentQuestionIdx];
             let isCorrect = false;
             if (currentQuestion.tipo_pergunta === 'multipla_escolha') {
               const correctOpt = (currentQuestion.opcoes || []).find((o: any) => o.correta === true || o.correta === 's');
               isCorrect = correctOpt && String(correctOpt.id) === String(answer);
             } else {
               isCorrect = String(currentQuestion.resposta_correta) === String(answer);
             }
             return isCorrect ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800';
           })()
        }`}>
          {(() => {
             const answer = answers[currentQuestion.id || currentQuestionIdx];
             let isCorrect = false;
             if (currentQuestion.tipo_pergunta === 'multipla_escolha') {
               const correctOpt = (currentQuestion.opcoes || []).find((o: any) => o.correta === true || o.correta === 's');
               isCorrect = correctOpt && String(correctOpt.id) === String(answer);
             } else {
               isCorrect = String(currentQuestion.resposta_correta) === String(answer);
             }
             return isCorrect ? (
                <>
                  <CircleCheck className="h-5 w-5 shrink-0 mt-0.5 text-green-600" />
                  <div>
                    <h4 className="font-semibold text-sm">A resposta está correta!</h4>
                    <p className="text-xs mt-1 text-green-700">Muito bem, você acertou esta questão.</p>
                  </div>
                </>
             ) : (
                <>
                  <XCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-600" />
                  <div>
                    <h4 className="font-semibold text-sm">Resposta incorreta</h4>
                    <p className="text-xs mt-1 text-red-700">Revise o conteúdo e tente novamente.</p>
                  </div>
                </>
             );
          })()}
        </div>
      )}

      {/* Question */}
      <div className="space-y-6">
        <div className="space-y-4">
          <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">
            {currentQuestion.tipo_pergunta === 'multipla_escolha' ? 'Múltipla Escolha' : 'Verdadeiro ou Falso'}
          </Badge>
          <div
            className="text-lg md:text-xl font-semibold leading-relaxed prose prose-sm max-w-none dark:prose-invert break-words [&_h1]:text-lg [&_h2]:text-lg [&_h3]:text-lg [&_h3]:font-semibold [&_p]:m-0 [&_h3]:m-0"
            dangerouslySetInnerHTML={{ __html: String(currentQuestion.enunciado || '').replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '').replace(/\sstyle\s*=\s*(["'])[\s\S]*?\1/gi, '') }}
          />
        </div>

        {/* Options */}
        <div className="space-y-3">
          {currentQuestion.tipo_pergunta === 'multipla_escolha' ? (
            (currentQuestion.opcoes || []).map((opt: any, oIdx: number) => {
              const isSelected = String(answers[currentQuestion.id || currentQuestionIdx]) === String(opt.id);
              const isCorrect = opt.correta === true || opt.correta === 's';
              
              let variantClass = 'border-muted hover:border-primary/50 hover:bg-muted/50';
              let iconClass = 'border-muted-foreground/30 group-hover:border-primary/50';
              
              if (showFeedback) {
                if (isCorrect) {
                  variantClass = 'border-green-500 bg-green-50 hover:bg-green-50 cursor-default';
                  iconClass = 'border-green-500 bg-green-500 text-white';
                } else if (isSelected) {
                  variantClass = 'border-red-500 bg-red-50 hover:bg-red-50 cursor-default';
                  iconClass = 'border-red-500 bg-red-500 text-white';
                } else {
                   variantClass = 'border-muted opacity-50 cursor-default';
                }
              } else if (isSelected) {
                variantClass = 'border-primary bg-primary/5 shadow-sm';
                iconClass = 'border-primary bg-primary text-white';
              }

              return (
                <button
                  key={opt.id || oIdx}
                  onClick={() => handleSelectOption(currentQuestion.id || currentQuestionIdx, opt.id)}
                  disabled={showFeedback}
                  className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3 group ${variantClass}`}
                >
                  <div className={`mt-0.5 shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${iconClass}`}>
                    {showFeedback ? (
                      isCorrect ? <Check className="h-3 w-3" /> : (isSelected ? <XCircle className="h-3 w-3" /> : (isSelected && <div className="w-2 h-2 rounded-full bg-white" />))
                    ) : (
                      isSelected && <div className="w-2 h-2 rounded-full bg-white" />
                    )}
                  </div>
                  <span className={`text-sm md:text-base ${isSelected || (showFeedback && isCorrect) ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                    {opt.texto}
                  </span>
                </button>
              );
            })
          ) : (
            ['verdadeiro', 'falso'].map((val) => {
              const isSelected = String(answers[currentQuestion.id || currentQuestionIdx]) === val;
              const isCorrect = String(currentQuestion.resposta_correta) === val;

              let variantClass = 'border-muted hover:border-primary/50 hover:bg-muted/50';
              let iconClass = 'border-muted-foreground/30 group-hover:border-primary/50';
              
              if (showFeedback) {
                if (isCorrect) {
                   variantClass = 'border-green-500 bg-green-50 hover:bg-green-50 cursor-default';
                   iconClass = 'border-green-500 bg-green-500 text-white';
                } else if (isSelected) {
                   variantClass = 'border-red-500 bg-red-50 hover:bg-red-50 cursor-default';
                   iconClass = 'border-red-500 bg-red-500 text-white';
                } else {
                   variantClass = 'border-muted opacity-50 cursor-default';
                }
              } else if (isSelected) {
                variantClass = 'border-primary bg-primary/5 shadow-sm';
                iconClass = 'border-primary bg-primary text-white';
              }

              return (
                <button
                  key={val}
                  onClick={() => handleSelectOption(currentQuestion.id || currentQuestionIdx, val)}
                  disabled={showFeedback}
                  className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3 group ${variantClass}`}
                >
                  <div className={`mt-0.5 shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${iconClass}`}>
                     {showFeedback ? (
                      isCorrect ? <Check className="h-3 w-3" /> : (isSelected ? <XCircle className="h-3 w-3" /> : (isSelected && <div className="w-2 h-2 rounded-full bg-white" />))
                    ) : (
                      isSelected && <div className="w-2 h-2 rounded-full bg-white" />
                    )}
                  </div>
                  <span className={`text-sm md:text-base capitalize ${isSelected || (showFeedback && isCorrect) ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                    {val}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {showFeedback && currentQuestion.explicacao && (
          <div className="bg-muted/50 p-4 rounded-lg text-sm border border-muted mt-4">
            <h4 className="font-semibold mb-1">Explicação:</h4>
            <div dangerouslySetInnerHTML={{ __html: currentQuestion.explicacao }} />
          </div>
        )}

        {/* Action Button: Docked bottom bar on mobile */}
        <div className="sticky bottom-0 z-30 bg-background/95 backdrop-blur-md border-t border-border/80 -mx-4 -mb-4 p-3 md:static md:bg-transparent md:border-0 md:p-0 md:m-0 flex justify-between items-center gap-2 mt-4 shadow-lg md:shadow-none">
          <Button 
            variant="ghost" 
            size="sm"
            onClick={() => setCurrentStep('intro')}
            className="text-muted-foreground text-xs md:text-sm h-9"
          >
            Sair
          </Button>
          <Button 
            disabled={!answers[currentQuestion.id || currentQuestionIdx]} 
            onClick={() => handleNext()}
            size="lg"
            className="flex-1 sm:flex-initial min-w-[140px] h-10 md:h-11 font-semibold text-sm shadow-md"
          >
 
            {showFeedback
              ? (currentQuestionIdx < questions.length - 1 ? 'Próxima Pergunta' : 'Ver Resultados')
              : (showFeedback === false && ((config.show_answers === true || config.show_answers === 's' || config.show_answers === 'true' || config.show_answers === 1) || config.mostrar_correcao === true) 
                  ? 'Verificar Resposta' 
                  : (currentQuestionIdx < questions.length - 1 ? 'Próxima Pergunta' : 'Finalizar Avaliação')
                )
            }
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * CourseContentViewer
 * pt-BR: Visualizador de conteúdo do curso; agora aceita `enrollmentId` para envio em progresso.
 * en-US: Course content viewer; now accepts `enrollmentId` to send with progress payloads.
 */
export default function CourseContentViewer({ 
  course, 
  onActivityChange, 
  enrollmentId,
  isFocusMode = false,
  onToggleFocusMode,
  onAccessExpired,
}: { 
  course: any; 
  onActivityChange?: (activity: any) => void; 
  enrollmentId?: string | number;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  onAccessExpired?: (info: { validadeAcesso?: string | null; message?: string }) => void;
}) {
  const { trackEvent } = useAnalytics();
  /**
   * Router hooks
   * pt-BR: Integra com o roteador para ler e atualizar a URL de cada atividade.
   * en-US: Integrates with the router to read and update the URL per activity.
   */
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showCertDialog, setShowCertDialog] = useState(false);
  const [certBannerDismissed, setCertBannerDismissed] = useState(false);
  const prevCertAllowedRef = useRef<boolean | null>(null);
  const certInitEnrollmentRef = useRef<string | number | undefined>(undefined);
  const certQueryParamHandledRef = useRef<boolean>(false);
  /**
   * collapseInactiveModules
   * pt-BR: Quando ativo (padrão true), opera como accordion mantendo aberto
   *        apenas o módulo que contém a atividade atual.
   * en-US: When active (defaults to true), acts as an accordion keeping open
   *        only the module containing the current activity.
   */
  const [collapseInactiveModules, setCollapseInactiveModules] = useState(true);
  /**
   * expandedModuleIndex
   * pt-BR: No modo accordion (collapseInactiveModules === true), guarda o índice do módulo aberto.
   * en-US: In accordion mode, stores the index of the single open module.
   */
  const [expandedModuleIndex, setExpandedModuleIndex] = useState<number | null>(null);
  /**
   * collapsedModules
   * pt-BR: Quando "Expandir todos" está ativo, controla recolhimento manual por módulo.
   * en-US: When "Expand all" is active, controls manual per-module collapse.
   */
  const [collapsedModules, setCollapsedModules] = useState<Record<number, boolean>>({});
  /**
   * Toast hook
   * pt-BR: Fornece API para mostrar toasts de feedback.
   * en-US: Provides API to show feedback toasts.
   */
  const { toast } = useToast();
  /**
   * curriculumModules
   * pt-BR: Quando há matrícula, guarda os módulos vindos do endpoint consolidado
   *        de currículo com progresso por atividade.
   * en-US: When enrollment exists, stores modules from consolidated curriculum
   *        endpoint with per-activity progress.
   */
  const [curriculumModules, setCurriculumModules] = useState<any[]>([]);

  /**
   * fetchEnrollmentCurriculum
   * pt-BR: Carrega currículo por matrícula e atualiza `curriculumModules`.
   * en-US: Loads curriculum by enrollment and updates `curriculumModules`.
   */
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!enrollmentId) return;
      try {
        const resp = await progressService.getEnrollmentCurriculum(enrollmentId);
        const mods = Array.isArray(resp?.curriculum) ? resp.curriculum : [];
        if (!cancelled) setCurriculumModules(mods);
      } catch {
        // fallback silencioso: mantém módulos do curso
      }
    };
    run();
    return () => { cancelled = true; };
  }, [enrollmentId]);

  /**
   * modules
   * pt-BR: Prefere módulos do currículo por matrícula quando disponíveis; senão,
   *        usa os módulos do curso como antes.
   * en-US: Prefers enrollment curriculum modules when available; otherwise uses
   *        course modules as before.
   */
  const modules: any[] = useMemo(() => {
    if (curriculumModules && curriculumModules.length > 0) return curriculumModules;
    const c = course || {};
    const arr = c?.modulos || c?.modules || [];
    return Array.isArray(arr) ? arr : [];
  }, [course, curriculumModules]);
  // console.log('modules', modules);
  
  /**
   * flatActivities
   * pt-BR: Lista achatada de todas atividades dos módulos para progressão/navegação.
   * en-US: Flattened list of all activities for progression/navigation.
   */
  const flatActivities: any[] = useMemo(() => {
    const all: any[] = [];
    modules.forEach((m: any, mi: number) => {
      const acts: any[] = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
      acts.forEach((a: any, ai: number) => {
        all.push({ ...a, _moduleIndex: mi, _activityIndex: ai });
      });
    });
    return all;
  }, [modules]);

  /**
   * searchTerm
   * pt-BR: Filtro por título/nome de atividade.
   * en-US: Filter by activity title/name.
   */
  const [searchTerm, setSearchTerm] = useState('');
  /**
   * deferredSearchTerm
   * pt-BR: Valor adiado da busca para reduzir renders durante digitação.
   * en-US: Deferred search value to reduce renders while typing.
   */
  const deferredSearchTerm = useDeferredValue(searchTerm);

  /**
   * filteredActivities
   * pt-BR: Lista achatada filtrada conforme busca.
   * en-US: Filtered flattened activities according to search.
   */
  const filteredActivities = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return flatActivities;
    return flatActivities.filter((a: any) => {
      const title = String(a?.titulo || a?.title || a?.name || '').toLowerCase();
      const moduleTitle = String(modules[a._moduleIndex]?.titulo || modules[a._moduleIndex]?.title || modules[a._moduleIndex]?.name || '').toLowerCase();
      return title.includes(term) || moduleTitle.includes(term);
    });
  }, [flatActivities, modules, deferredSearchTerm]);

  /**
   * currentIndex
   * pt-BR: Índice atual na lista filtrada.
   * en-US: Current index in the filtered list.
   */
  const [currentIndex, setCurrentIndex] = useState(0);

  /**
   * completedIds
   * pt-BR: IDs de atividades concluídas; carrega de localStorage e API.
   * en-US: Completed activity IDs; loads from localStorage and API.
   */
  const courseId = course?.id ?? course?.course_id ?? course?.token ?? 'course';
  const storageKey = `course_completed_${courseId}`;
  const [completedIds, setCompletedIds] = useState<Set<string | number>>(new Set<string | number>());
  /**
   * progressLoading
   * pt-BR: Indica se o progresso está sendo sincronizado com o servidor.
   * en-US: Indicates whether progress is being synchronized with the server.
   */
  const [progressLoading, setProgressLoading] = useState<boolean>(true);
  /**
   * progressMap
   * pt-BR: Mapa de progresso por atividade (seconds/completed) vindo da API.
   * en-US: Per-activity progress map (seconds/completed) from API.
   */
  const [progressMap, setProgressMap] = useState<Record<string, { seconds: number; completed: boolean }>>({});
  /**
   * lastCompletedId / nextActivityId
   * pt-BR: Última concluída e próxima atividade sugerida pela API.
   * en-US: Last completed and next suggested activity from API.
   */
  const [lastCompletedId, setLastCompletedId] = useState<string | number | undefined>(undefined);
  const [nextActivityId, setNextActivityId] = useState<string | number | undefined>(undefined);
  /**
   * lastProgressRef
   * pt-BR: Mantém último progresso retornado pela API para retomada (atividade/segundos).
   * en-US: Holds last progress returned by the API for resume (activity/seconds).
   */
  const lastProgressRef = useRef<{ activityId?: string | number; moduleId?: string | number; seconds?: number }>({});
  /**
   * playbackExists
   * pt-BR: Indica, via API, se há posição salva para a atividade atual.
   * en-US: Indicates, via API, whether there is a saved position for the current activity.
   */
  const [playbackExists, setPlaybackExists] = useState<boolean>(false);
  /**
   * autoSelectOnceRef
   * pt-BR: Evita redefinir a seleção inicial repetidamente após sincronizações.
   * en-US: Prevents redefining initial selection repeatedly after syncs.
   */
  const autoSelectOnceRef = useRef<boolean>(false);
  /**
   * selectionIntentRef
   * pt-BR: Guarda a intenção da seleção atual: 'user' quando o usuário
   *        clicou diretamente em uma atividade concluída para revisar;
   *        'auto' quando a seleção foi definida automaticamente (inicial,
   *        navegação Próximo/Anterior, busca, etc.). Usado para manter o
   *        auto-skip ativo apenas em seleções automáticas.
   * en-US: Holds the intent of the current selection: 'user' when the user
   *        explicitly clicked a completed activity to review; 'auto' when the
   *        selection was set automatically (initial, Next/Previous, search,
   *        etc.). Used to keep auto-skip active only on automatic selections.
   */
  const selectionIntentRef = useRef<'user' | 'auto'>('auto');
  const [showSidebar, setShowSidebar] = useState<boolean>(true);
  const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(false);
  const [showGrades, setShowGrades] = useState<boolean>(false);
  /**
   * generatingCert
   * pt-BR: Estado de geração de certificado (PDF) para feedback no botão.
   * en-US: Certificate (PDF) generation state for button feedback.
   */
  const [generatingCert, setGeneratingCert] = useState<boolean>(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

  /**
   * fetchCurriculum
   * pt-BR: Sincroniza o currículo e progresso com o backend.
   * en-US: Syncs curriculum and progress with backend.
   */
  const fetchCurriculum = async () => {
    if (!enrollmentId) return;
    setProgressLoading(true);
    try {
      const cur = await progressService.getEnrollmentCurriculum(enrollmentId);
      const curriculum = Array.isArray((cur as any)?.curriculum) ? (cur as any).curriculum : [];
      const allActivities: any[] = [];
      curriculum.forEach((m: any) => {
        const arr = Array.isArray(m?.atividades) ? m.atividades : [];
        arr.forEach((a: any) => allActivities.push(a));
      });
      // completed_ids
      const apiIds = allActivities
        .filter((a) => Boolean(a?.completed))
        .map((a) => String(a?.id ?? a?.activity_id))
        .filter((sid) => !!sid);
      setCompletedIds(new Set(apiIds));
      try { localStorage.setItem(storageKey, JSON.stringify(apiIds)); } catch {}
      // progressMap
      const pm: Record<string, { seconds: number; completed: boolean }> = {};
      allActivities.forEach((a) => {
        const aid = a?.id ?? a?.activity_id;
        if (aid !== undefined && aid !== null) {
          const sid = String(aid);
          const secs = Number(a?.seconds ?? a?.config?.seconds ?? 0) || 0;
          const done = Boolean(a?.completed ?? a?.config?.completed);
          pm[sid] = { seconds: secs, completed: done };
          try {
            const posKey = positionKey(courseId, sid);
            if (done) {
              localStorage.removeItem(posKey);
            } else if (secs > 0) {
              localStorage.setItem(posKey, String(Math.floor(secs)));
            }
          } catch {}
        }
      });
      setProgressMap(pm);
      // lastCompletedId: último concluído pela ordem de updated_at ou ordem natural
      let lastCompletedId: string | number | undefined = undefined;
      try {
        const completedOrdered = allActivities
          .filter((a) => Boolean(a?.completed))
          .sort((a, b) => {
            const ta = a?.updated_at ? Date.parse(a.updated_at) : -Infinity;
            const tb = b?.updated_at ? Date.parse(b.updated_at) : -Infinity;
            return tb - ta; // desc
          });
        lastCompletedId = completedOrdered[0]?.id ?? completedOrdered[0]?.activity_id;
      } catch {}
      if (lastCompletedId !== undefined && lastCompletedId !== null) setLastCompletedId(lastCompletedId);
      // Seleção inicial (uma vez): 1) needs_resume; 2) primeiro não concluído
      if (!autoSelectOnceRef.current) {
        const completedSet = new Set(apiIds);
        let pickIndex = -1;
        // 1) primeira atividade com needs_resume e não concluída
        for (let i = 0; i < filteredActivities.length; i++) {
          const a = filteredActivities[i];
          const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
          const sid = String(id);
          const pmItem = progressMap[sid];
          const needsResume = pmItem ? (pmItem.seconds > 0 && !pmItem.completed) : false;
          const isDone = completedSet.has(sid);
          if (needsResume && !isDone) { pickIndex = i; break; }
        }
        // 2) primeira não concluída
        if (pickIndex < 0) {
          for (let i = 0; i < filteredActivities.length; i++) {
            const a = filteredActivities[i];
            const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
            if (!completedSet.has(String(id))) { pickIndex = i; break; }
          }
        }
        if (pickIndex >= 0) {
          selectionIntentRef.current = 'auto';
          setCurrentIndex(pickIndex);
        }
        autoSelectOnceRef.current = true;
      }
    } catch {}
    finally {
      setProgressLoading(false);
    }
  };

  /**
   * currentActivity
   * pt-BR: Atividade selecionada para exibição.
   * en-US: Selected activity to render.
   */
  const currentActivity = filteredActivities[currentIndex];

  /**
   * currentActivityKeyForComments
   * pt-BR: ID estável da atividade atual para listar e publicar comentários.
   * en-US: Stable ID for current activity to list and post comments.
   */
  const currentActivityKeyForComments = useMemo(() => {
    const a: any = currentActivity;
    if (!a) return '';
    return String((a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`));
  }, [currentActivity]);

  /**
   * Comentários: estado local e integração com API
   * pt-BR: Min/máx de caracteres, rascunho e avaliação por estrelas.
   * en-US: Min/max characters, draft text and star rating.
   */
  const COMMENT_MIN = 3;
  const COMMENT_MAX = 500;
  const [draft, setDraft] = useState('');
  const [rating, setRating] = useState<number>(0);
  const queryClient = useQueryClient();

  /**
   * commentsQuery
   * pt-BR: Busca comentários aprovados para a atividade atual.
   * en-US: Fetch approved comments for the current activity.
   */
  const commentsQuery = useQuery({
    queryKey: ['activity-comments', currentActivityKeyForComments],
    enabled: Boolean(currentActivityKeyForComments),
    queryFn: async () => {
      if (!currentActivityKeyForComments) return [] as any[];
      const res = await commentsService.listForActivity(currentActivityKeyForComments);
      return Array.isArray(res) ? res : (res as any)?.data ?? [];
    },
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  /**
   * createMutation
   * pt-BR: Envia novo comentário para moderação.
   * en-US: Submit a new comment for moderation.
   */
  const createMutation = useMutation({
    mutationFn: async (text: string) => {
      return commentsService.createComment({
        target_type: 'activity',
        target_id: currentActivityKeyForComments,
        body: text,
        rating: rating,
      });
    },
    onSuccess: () => {
      toast({ title: 'Comentário enviado', description: 'Seu comentário foi enviado para moderação.' });
      setDraft('');
      setRating(0);
      queryClient.invalidateQueries({ queryKey: ['activity-comments', currentActivityKeyForComments] });
    },
    onError: () => {
      toast({ title: 'Falha ao enviar', description: 'Não foi possível enviar seu comentário.', variant: 'destructive' } as any);
    },
  });

  /**
   * readingRemaining
   * pt-BR: Segundos restantes para concluir atividades de leitura/arquivo.
   * en-US: Remaining seconds to complete reading/file activities.
   */
  const [readingRemaining, setReadingRemaining] = useState<number>(0);
  
  // (perf) evita logs em produção
  /**
   * syncActivityUrl effect
   * pt-BR: Atualiza `?activity=<id>` na URL quando a atividade atual muda.
   * en-US: Updates `?activity=<id>` in the URL when the current activity changes.
   */
  useEffect(() => {
    if (!currentActivity) return;
    try {
      const params = new URLSearchParams(location.search);
      const id = getActivityId(currentActivity, currentActivity?._moduleIndex, currentActivity?._activityIndex);
      const sid = String(id);
      if (params.get('activity') !== sid) {
        params.set('activity', sid);
        navigate({ search: `?${params.toString()}` }, { replace: true });
      }
    } catch {}
  }, [currentActivity, location.search, navigate]);
  /**
   * onActivityChange effect
   * pt-BR: Notifica o pai quando a atividade atual muda.
   * en-US: Notifies parent when current activity changes.
   */
  useEffect(() => {
    if (onActivityChange && currentActivity) {
      try {
        onActivityChange(currentActivity);
      } catch {}
    }
  }, [currentActivity, onActivityChange]);

  /**
   * Garante que ao mudar de atividade o módulo ativo seja aberto no modo accordion
   */
  useEffect(() => {
    if (currentActivity && (currentActivity as any)._moduleIndex !== undefined) {
      const activeModIdx = Number((currentActivity as any)._moduleIndex);
      setExpandedModuleIndex(activeModIdx);
      if (collapseInactiveModules) {
        setCollapsedModules((prev) => {
          if (!prev[activeModIdx]) return prev;
          const next = { ...prev };
          delete next[activeModIdx];
          return next;
        });
      }
    }
  }, [currentActivity, collapseInactiveModules]);

  /**
   * progressText
   * pt-BR: Texto de progresso tipo "X of Y items".
   * en-US: Progress text like "X of Y items".
   */
  const progressText = useMemo(() => {
    // pt-BR: "X de Y itens" para o indicador de progresso
    // en-US: "X of Y items" for the progress indicator
    return `${Math.min(currentIndex + 1, filteredActivities.length)} de ${filteredActivities.length} itens`;
  }, [currentIndex, filteredActivities.length]);

  /**
   * courseTotalLabel
   * pt-BR: Duração total do curso somando atividades/módulos.
   * en-US: Course total duration summing activities/modules.
   */
  const courseTotalLabel = useMemo(() => {
    const total = modules.reduce((acc, m) => acc + getModuleTotalSeconds(m), 0);
    return total ? `Total ${formatDuration(total)}` : '';
  }, [modules]);

  /**
   * Duration helpers
   * pt-BR: Converte valores em segundos e formata como "xh ym".
   * en-US: Converts values to seconds and formats as "xh ym".
   */
  function toSeconds(val: any, unit: string) {
    const v = Number(val || 0);
    const u = String(unit || '').toLowerCase();
    if (!v) return 0;
    if (u.includes('seg')) return v;
    if (u.includes('min')) return v * 60;
    if (u.includes('h')) return v * 3600;
    return v;
  }
  /**
   * formatDuration
   * pt-BR: Formata segundos para o padrão fixo "hh:mm:ss" (zero à esquerda).
   * en-US: Formats seconds to fixed "hh:mm:ss" (zero-padded).
   */
  function formatDuration(seconds: number) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(ss)}`;
  }

  /**
   * Reply state (WordPress-like)
   * pt-BR: Rascunhos e visibilidade de respostas por comentário + profundidade máxima.
   * en-US: Per-comment reply drafts and visibility + maximum nested depth.
   */
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyVisible, setReplyVisible] = useState<Record<string, boolean>>({});
  const MAX_REPLY_DEPTH = 3;

  /**
   * replyMutation
   * pt-BR: Envia resposta do aluno vinculada ao `parent_id` sem avaliação.
   * en-US: Submits a student reply linked to `parent_id` without rating.
   */
  const replyMutation = useMutation({
    mutationFn: async (vars: { parentId: number | string; body: string }) => {
      return commentsService.createComment({
        target_type: 'activity',
        target_id: currentActivityKeyForComments,
        body: vars.body,
        parent_id: Number(vars.parentId),
        rating: null,
      });
    },
    onSuccess: (_data, vars) => {
      try {
        toast({ title: 'Resposta enviada', description: 'Sua resposta foi enviada para moderação.' });
      } catch {}
      setReplyDrafts((prev) => ({ ...prev, [String(vars.parentId)]: '' }));
      queryClient.invalidateQueries({ queryKey: ['activity-comments', currentActivityKeyForComments] });
    },
    onError: () => {
      try {
        toast({ title: 'Falha ao responder', description: 'Não foi possível enviar sua resposta.', variant: 'destructive' } as any);
      } catch {}
    },
  });

  /**
   * renderCommentItem
   * pt-BR: Renderiza um comentário aprovado com avatar, autor, data e avaliação.
   *        Respostas são indentadas e exibidas em threads limpas.
   * en-US: Renders an approved comment with avatar, author, date and rating.
   *        Replies are indented and shown in clean threads.
   */
  const renderCommentItem = (c: any, depth: number = 0) => {
    const authorRaw = String(c?.user_name ?? c?.user?.name ?? c?.user?.nome ?? c?.author ?? 'Aluno').trim();
    
    /**
     * pt-BR: Anonimiza o nome exibindo apenas o primeiro nome e a inicial do sobrenome.
     * en-US: Anonymizes name showing only the first name and the surname's initial.
     */
    const anonymizeName = (fullName: string) => {
      const parts = fullName.split(' ').filter(Boolean);
      if (parts.length <= 1) return fullName;
      const firstName = parts[0];
      const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
      return `${firstName} ${lastInitial}.`;
    };

    const author = anonymizeName(authorRaw);

    const avatarUrl = c?.user_avatar ?? c?.user?.avatar ?? c?.avatar ?? '';
    const initials = authorRaw.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'A';
    const created = c?.created_at 
      ? formatDistanceToNow(new Date(String(c.created_at)), { addSuffix: true, locale: ptBR })
      : '';
    const ratingVal = Number(c?.rating ?? 0);
    const replies: any[] = Array.isArray(c?.replies) ? c.replies : [];
    const idStr = String(c?.id ?? '');
    const canReplyHere = depth < MAX_REPLY_DEPTH;
    const replyText = (replyDrafts[idStr] ?? '').slice(0, COMMENT_MAX);
    const isVisible = replyVisible[idStr];

    return (
      <div className={`${depth > 0 ? 'mt-4 ml-6 md:ml-10 border-l-2 border-muted/50 pl-4 md:pl-6' : 'mt-8'}`}>
        <div className="flex gap-4 group">
          <Avatar className="h-10 w-10 md:h-12 md:w-12 shrink-0 border-2 border-white shadow-md ring-1 ring-slate-100">
            <AvatarImage src={avatarUrl} alt={author} />
            <AvatarFallback className="bg-slate-50 text-slate-400 text-xs font-black">{initials}</AvatarFallback>
          </Avatar>
          
          <div className="flex-1 min-w-0">
            <div className="bg-white dark:bg-slate-900 hover:shadow-lg hover:shadow-slate-200/50 dark:hover:shadow-none transition-all duration-300 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 shadow-sm relative">
              <div className="flex items-center justify-between mb-3">
                <div className="flex flex-col">
                  <span className="text-sm font-black text-slate-900 dark:text-slate-100 leading-none tracking-tight">{author}</span>
                  {created && <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 mt-1.5 leading-none">{created}</span>}
                </div>
                
                {ratingVal > 0 && (
                  <div className="flex items-center gap-0.5 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1 rounded-full border border-slate-100 dark:border-slate-700 shadow-sm">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`h-3 w-3 ${n <= ratingVal ? 'text-amber-400 fill-amber-400' : 'text-slate-200 dark:text-slate-700'}`} />
                    ))}
                  </div>
                )}
              </div>
              
              <div className="text-[14px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap font-medium leading-relaxed">
                {String(c?.body ?? '')}
              </div>

              {canReplyHere && (
                <div className="mt-4 flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-3">
                   {!isVisible ? (
                    <button
                      onClick={() => setReplyVisible((prev) => ({ ...prev, [idStr]: true }))}
                      className="text-[10px] font-black uppercase tracking-widest text-primary hover:text-primary/80 flex items-center gap-2 transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      Responder
                    </button>
                  ) : <div></div>}
                </div>
              )}
            </div>

            {canReplyHere && isVisible && (
              <div className="mt-4 bg-slate-50 dark:bg-slate-800/30 rounded-3xl p-5 border border-slate-100 dark:border-slate-700 animate-in fade-in slide-in-from-top-2">
                <div className="flex items-center justify-between mb-4">
                  <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Sua resposta</Label>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-[10px] font-black uppercase tracking-widest hover:text-rose-500"
                    onClick={() => setReplyVisible((prev) => ({ ...prev, [idStr]: false }))}
                  >
                    Cancelar
                  </Button>
                </div>
                <Textarea
                  value={replyText}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [idStr]: e.target.value.slice(0, COMMENT_MAX) }))}
                  placeholder="Seu comentário ou dúvida..."
                  className="min-h-[100px] bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 rounded-2xl focus-visible:ring-primary shadow-inner text-sm font-medium"
                />
                <div className="mt-4 flex items-center justify-between">
                  <span className={`text-[10px] font-black uppercase tracking-widest ${replyText.trim().length >= COMMENT_MIN ? 'text-emerald-500' : 'text-muted-foreground/40'}`}>
                    {replyText.trim().length} / {COMMENT_MAX}
                  </span>
                  <Button
                    size="sm"
                    className="h-9 px-6 rounded-xl font-black uppercase tracking-widest text-[10px] shadow-md hover:shadow-lg transition-all"
                    onClick={() => {
                      const text = replyText.trim();
                      if (!text || text.length < COMMENT_MIN || text.length > COMMENT_MAX) return;
                      replyMutation.mutate({ parentId: idStr, body: text });
                    }}
                    disabled={replyMutation.isPending || replyText.trim().length < COMMENT_MIN}
                  >
                    {replyMutation.isPending ? (
                      <><Loader2 className="mr-2 h-3 w-3 animate-spin" /> Enviando...</>
                    ) : 'Enviar Resposta'}
                  </Button>
                </div>
              </div>
            )}

            {Array.isArray(replies) && replies.length > 0 && (
              <div className="mt-4 space-y-4">
                {replies.map((r) => (
                  <div key={String(r?.id ?? Math.random())} className="animate-in fade-in slide-in-from-left-2 duration-500">
                    {renderCommentItem(r, depth + 1)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  /**
   * readingUrgencyClass
   * pt-BR: Retorna classes de cor do badge conforme segundos restantes.
   *        <=10s: vermelho; <=60s: amarelo; caso contrário: azul.
   * en-US: Returns badge color classes based on remaining seconds.
   *        <=10s: red; <=60s: yellow; otherwise: blue.
   */
  function readingUrgencyClass(remaining: number) {
    if (remaining <= 10) return 'bg-red-100 text-red-700';
    if (remaining <= 60) return 'bg-yellow-100 text-yellow-700';
    return 'bg-blue-100 text-blue-700';
  }

  /**
   * getDurationLabel
   * pt-BR: Retorna rótulo de duração baseado em `duracao` e `unidade_duracao`.
   * en-US: Returns duration label using `duracao` and `unidade_duracao`.
   */
  const getDurationLabel = (a: any) => {
    const val = a?.duracao ?? a?.duration ?? '';
    const unit = String(a?.unidade_duracao ?? a?.type_duration ?? '').toLowerCase();
    const secs = toSeconds(val, unit);
    return secs ? formatDuration(secs) : '';
  };

  /**
   * isVideo / isDocument / isLink
   * pt-BR: Helpers para tipo de atividade.
   * en-US: Helpers for activity type.
   */
  /**
   * getType / isVideo / isDocument / isLink
   * pt-BR: Mapeia o tipo de atividade considerando o payload da API (video, arquivo, leitura).
   * en-US: Maps activity type considering API payload (video, arquivo, leitura).
   */
  const getType = (a: any) => String(a?.tipo_atividade || a?.type_activities || a?.tipo || '').toLowerCase();
  const isVideo = (a: any) => getType(a).includes('video');
  const isQuiz = (a: any) => getType(a).includes('quiz') || getType(a).includes('prova');
  const isDocument = (a: any) => {
    const t = getType(a);
    if (t.includes('document') || t.includes('pdf') || t.includes('arquivo')) return true;
    const raw = String(a?.arquivo_url || a?.url || a?.conteudo || a?.content || '').toLowerCase();
    return raw.endsWith('.pdf') || raw.endsWith('.doc') || raw.endsWith('.docx') || raw.endsWith('.txt');
  };
  const isUrlText = (txt?: any) => {
    const s = String(txt || '').trim().toLowerCase();
    return !!s && (/^https?:\/\//.test(s) || s.startsWith('www.'));
  };
  const isLink = (a: any) => {
    const t = getType(a);
    if (t.includes('link')) return true;
    if (t.includes('leitura')) {
      const raw = a?.url || a?.video_url || a?.arquivo_url || a?.conteudo || a?.content || '';
      return isUrlText(raw);
    }
    return false;
  };

  /**
   * sanitizeUrl
   * pt-BR: Remove crases/backticks e espaços excedentes dos campos de URL vindos da API.
   * en-US: Removes backticks and extra spaces from URL-like fields from API.
   */
  const sanitizeUrl = (u?: any) => {
    const s = String(u || '').trim();
    // remove backticks and surrounding spaces
    return s.replace(/^`+|`+$/g, '').trim();
  };

  /**
   * getVideoProvider
   * pt-BR: Detecta provedor do vídeo a partir da URL (youtube, vimeo, mp4, unknown).
   * en-US: Detects video provider from URL (youtube, vimeo, mp4, unknown).
   */
  const getVideoProvider = (u?: string) => {
    const url = String(u || '').toLowerCase();
    if (!url) return 'unknown';
    if (url.includes('youtube.com/watch') || url.includes('youtube.com/embed') || url.includes('youtu.be/')) return 'youtube';
    if (url.includes('vimeo.com/') || url.includes('player.vimeo.com/video/')) return 'vimeo';
    if (url.endsWith('.mp4')) return 'mp4';
    return 'unknown';
  };

  /**
   * getYouTubeIdFromAnyUrl
   * pt-BR: Extrai o ID do YouTube de URLs nos formatos watch/embed/youtu.be.
   * en-US: Extracts YouTube ID from watch/embed/youtu.be URL formats.
   */
  const getYouTubeIdFromAnyUrl = (u?: string) => {
    const url = String(u || '').trim();
    if (!url) return '';
    try {
      if (url.includes('youtube.com/watch')) {
        const idMatch = url.match(/[?&]v=([^&#]+)/);
        return idMatch?.[1] || '';
      }
      if (url.includes('youtube.com/embed/')) {
        const after = url.split('youtube.com/embed/')[1] || '';
        return (after.split('?')[0] || '').trim();
      }
      if (url.includes('youtu.be/')) {
        const after = url.split('youtu.be/')[1] || '';
        return (after.split('?')[0] || '').trim();
      }
    } catch {}
    return '';
  };

  /**
   * toEmbedUrl
   * pt-BR: Converte uma URL de YouTube/Vimeo para a forma de embed.
   * en-US: Converts a YouTube/Vimeo URL to an embeddable URL.
   */
  const toEmbedUrl = (url: string) => {
    const u = sanitizeUrl(url);
    if (!u) return '';
    // YouTube patterns
    if (u.includes('youtube.com/watch')) {
      const idMatch = u.match(/[?&]v=([^&#]+)/);
      const vid = idMatch?.[1];
      if (vid) return `https://www.youtube.com/embed/${vid}`;
    }
    if (u.includes('youtu.be/')) {
      const id = u.split('youtu.be/')[1]?.split('?')[0];
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
    // Vimeo pattern
    if (u.includes('vimeo.com/')) {
      const id = u.split('vimeo.com/')[1]?.split('?')[0]?.replace(/[^0-9]/g, '');
      if (id) return `https://player.vimeo.com/video/${id}`;
    }
    return resolveEadControlPlayUrl(u);
  };

  /**
   * getActivityUrl
   * pt-BR: Resolve a URL adequada para a atividade, incluindo embed para vídeos.
   * en-US: Resolves the proper URL for activity, including embed for videos.
   */
  const getActivityUrl = (a: any) => {
    const t = getType(a);
    const base = sanitizeUrl(a?.url || a?.video_url || a?.arquivo_url || a?.conteudo || a?.content || '');
    if (!base) return '';
    if (t.includes('video')) return toEmbedUrl(base);
    return base;
  };

  /**
   * getActivityProvider
   * pt-BR: Determina o provedor do vídeo considerando URL original e de embed.
   * en-US: Determines video provider considering original and embed URL.
   */
  const getActivityProvider = (a: any) => {
    const raw = sanitizeUrl(a?.url || a?.video_url || a?.arquivo_url || a?.conteudo || a?.content || '');
    const embed = getActivityUrl(a);
    const pRaw = getVideoProvider(raw);
    const pEmbed = getVideoProvider(embed);
    return pEmbed !== 'unknown' ? pEmbed : pRaw;
  };

  /**
   * buildVideoEmbedUrlWithApi
   * pt-BR: Ajusta a URL de embed para habilitar APIs (YouTube/Vimeo) com player_id e origin.
   * en-US: Adjusts embed URL to enable APIs (YouTube/Vimeo) with player_id and origin.
   */
  const buildVideoEmbedUrlWithApi = (embedUrl: string, playerId: string) => {
    try {
      const url = new URL(embedUrl, window.location.origin);
      const isYouTube = /youtube\.com\/embed\//.test(url.pathname + url.href);
      const isVimeo = /player\.vimeo\.com\/video\//.test(url.pathname + url.href);
      if (isYouTube) {
        if (!url.searchParams.has('enablejsapi')) url.searchParams.set('enablejsapi', '1');
        if (!url.searchParams.has('origin')) url.searchParams.set('origin', window.location.origin);
      }
      if (isVimeo) {
        if (!url.searchParams.has('api')) url.searchParams.set('api', '1');
        if (!url.searchParams.has('player_id')) url.searchParams.set('player_id', playerId);
      }
      return url.toString();
    } catch {
      // fallback if URL parsing fails
      const sep = embedUrl.includes('?') ? '&' : '?';
      if (embedUrl.includes('youtube.com/embed')) {
        return `${embedUrl}${sep}enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
      }
      if (embedUrl.includes('player.vimeo.com/video')) {
        return `${embedUrl}${sep}api=1&player_id=${encodeURIComponent(playerId)}`;
      }
      return embedUrl;
    }
  };

  /**
   * getActivityId
   * pt-BR: Obtém o identificador único da atividade (fallback no índice).
   * en-US: Gets the unique activity identifier (falls back to index).
   */
/**
 * getActivityId
 * pt-BR: Retorna o identificador único da atividade, normalizando `id`/`activity_id` para string.
 * en-US: Returns the unique activity identifier, normalizing `id`/`activity_id` to string.
 */
const getActivityId = (a: any, mi?: number, ai?: number) => a?.id ?? a?.activity_id ?? `${mi}-${ai}`;

/**
 * htmlEquals / normalizeHtmlForCompare
 * pt-BR: Compara HTMLs ignorando tags e espaços para detectar duplicação.
 * en-US: Compares HTML strings ignoring tags and whitespace to detect duplication.
 */
function normalizeHtmlForCompare(s: string): string {
  const text = String(s || '');
  const stripped = text.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  return stripped.replace(/\s+/g, ' ').toLowerCase();
}
function htmlEquals(a: string, b: string): boolean {
  return normalizeHtmlForCompare(a) === normalizeHtmlForCompare(b);
}

  /**
   * loadYouTubeAPI
   * pt-BR: Carrega a API de IFrame do YouTube e retorna uma Promise quando pronta.
   * en-US: Loads YouTube IFrame API and returns a Promise when ready.
   */
  const loadYouTubeAPI = (() => {
    let promise: Promise<void> | null = null;
    return () => {
      if (promise) return promise;
      promise = new Promise<void>((resolve) => {
        if ((window as any).YT && (window as any).YT.Player) return resolve();
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
        (window as any).onYouTubeIframeAPIReady = () => resolve();
      });
      return promise;
    };
  })();

  /**
   * useVideoResume
   * pt-BR: Integra com APIs de YouTube/Vimeo para registrar posição e retomar reprodução.
   * en-US: Integrates with YouTube/Vimeo APIs to record position and resume playback.
   */
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const html5VideoRef = useRef<HTMLVideoElement | null>(null);
  /**
   * youtubeContainerRef
   * pt-BR: Contêiner para inicializar o player do YouTube via API oficial.
   * en-US: Container to initialize the YouTube player via official API.
   */
  const youtubeContainerRef = useRef<HTMLDivElement | null>(null);
  const playerCleanupRef = useRef<() => void>(() => {});
  /**
   * durationRef
   * pt-BR: Armazena a duração total do vídeo atual para envio em `complete`.
   * en-US: Stores total duration of the current video to send in `complete`.
   */
  const durationRef = useRef<number>(0);
  /**
   * endedMarkedRef
   * pt-BR: Garante que a conclusão da atividade de vídeo seja marcada apenas uma vez por término.
   * en-US: Ensures video activity completion is marked only once per end event.
   */
  const endedMarkedRef = useRef<boolean>(false);
  /**
   * activeActivityIdRef
   * pt-BR: Guarda o ID da atividade atualmente ativa para proteger handlers
   *        assíncronos de marcar outra atividade indevidamente.
   * en-US: Stores the currently active activity ID to guard async handlers
   *        from marking a different activity inadvertently.
   */
  const activeActivityIdRef = useRef<any>(null);
  /**
   * startedPlaybackRef
   * pt-BR: Marca se a reprodução já iniciou ao menos uma vez. Usado para evitar
   *        chamadas de salvamento ao abrir a atividade sem ter reproduzido.
   * en-US: Flags whether playback has started at least once. Used to prevent
   *        save requests on activity open before any playback.
   */
  const startedPlaybackRef = useRef<boolean>(false);
  /**
   * getCurrentTimeRef
   * pt-BR: Função corrente para obter a posição atual do player, usada em flush.
   * en-US: Current function to get player's current time, used for flush.
   */
  const getCurrentTimeRef = useRef<() => number>(() => 0);
  /**
   * lastKnownTimeRef
   * pt-BR: Última posição conhecida (útil para Vimeo e fallback postMessage).
   * en-US: Last known position (useful for Vimeo and postMessage fallback).
   */
  const lastKnownTimeRef = useRef<number>(0);
  const saveVideoProgressOnPauseRef = useRef<(seconds: number) => void>(() => {});
  const completingActivityRef = useRef<string | null>(null);
  const expiredNotifiedRef = useRef<boolean>(false);
  const [currentPlaybackStartTime, setCurrentPlaybackStartTime] = useState<number>(0);

  const handleProgressWriteError = (err: any, fallbackMessage: string) => {
    const expiredInfo = extractAccessExpiredError(err);
    if (expiredInfo.isExpired) {
      if (!expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        toast({
          title: 'Acesso expirado',
          description: expiredInfo.message || 'O prazo de acesso desta matrícula expirou. Seu progresso não pôde ser salvo.',
          variant: 'destructive',
        });
      }
      onAccessExpired?.({
        validadeAcesso: expiredInfo.validadeAcesso,
        message: expiredInfo.message,
      });
      return;
    }
    toast({
      title: 'Erro ao salvar progresso',
      description: fallbackMessage,
      variant: 'destructive',
    });
  };

  const setActivityCompletionLocal = (activityId: string | number, completed: boolean) => {
    setCompletedIds((prev) => {
      const next = new Set<string | number>(prev);
      const sid = String(activityId);
      if (completed) {
        next.add(sid);
      } else {
        next.delete(sid);
      }
      try { localStorage.setItem(storageKey, JSON.stringify(Array.from(next))); } catch {}
      return next;
    });
  };

  /* 
   * pt-BR: Função de conclusão movida para o escopo do componente para acesso no JSX.
   * en-US: Completion function moved to component scope for JSX access.
   */
  const markCompleteAndAdvance = async (score?: number) => {
    const a = currentActivity;
    if (!a) return;
    const mi = a._moduleIndex;
    const aid = getActivityId(a, mi, a._activityIndex);
    const cid = courseId;
    
    // pt-BR: Garante que o handler só execute para a atividade ativa.
    // en-US: Ensure handler runs only for the active activity.
    if (String(activeActivityIdRef.current) !== String(aid)) return;
    if (endedMarkedRef.current) return;
    endedMarkedRef.current = true;
    const sid = String(aid);
    const wasCompleted = completedIds.has(sid) || completedIds.has(aid);
    completingActivityRef.current = sid;
    try {
      const id = aid;
      const metaSecs = Math.round(Number(toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration))) || 0);
      const playerSecs = Math.round(Number(durationRef.current || 0) || 0);
      const secondsPayload = playerSecs || metaSecs || 0;
      const configPayload = score !== undefined ? { score } : {};
      
      setActivityCompletionLocal(id, true);
      await progressService.toggleActivityCompletion({
        course_id: cid,
        module_id: modules[mi]?.module_id ?? modules[mi]?.id,
        activity_id: id,
        completed: true,
        seconds: secondsPayload,
        id_matricula: enrollmentId,
        config: configPayload
      });
      // pt-BR: Atualiza currículo para refletir nota e conclusão.
      // en-US: Refresh curriculum to reflect grade and completion.
      fetchCurriculum();
      // pt-BR: Avança para a próxima atividade não concluída apenas após sucesso na API.
      // en-US: Advance to the next not-completed activity only after API success.
      navigateToNextUncompleted();
    } catch (err) {
      setActivityCompletionLocal(aid, wasCompleted);
      endedMarkedRef.current = false;
      handleProgressWriteError(err, 'Não foi possível salvar a conclusão da atividade. Tente novamente.');
    } finally {
      if (completingActivityRef.current === sid) {
        completingActivityRef.current = null;
      }
    }
  };
  
  const positionKey = (cid: any, aid: any) => `course_video_pos_${cid}_${aid}`;

  useEffect(() => {
    playerCleanupRef.current?.();
    playerCleanupRef.current = () => {};
    const a = currentActivity;
    if (!a) return;
    const mi = a._moduleIndex;
    const ai = a._activityIndex;
    const aid = getActivityId(a, mi, ai);
    const cid = course?.id ?? course?.course_id ?? course?.token ?? 'course';
    // Rastrear visualização da atividade
    if (aid && !isNaN(Number(aid))) {
        trackEvent('view', {
            resource_type: 'App\\Models\\Activity',
            resource_id: Number(aid),
            url: window.location.href,
            metadata: {
                course_id: cid,
                module_index: mi,
                activity_index: ai,
                title: a.titulo || a.title
            }
        });
    }

    // pt-BR: Atualiza guarda de atividade ativa e reseta refs que podem vazar estado.
    // en-US: Update active activity guard and reset refs that may leak state.
    activeActivityIdRef.current = aid;
    durationRef.current = 0;
    lastKnownTimeRef.current = 0;
    getCurrentTimeRef.current = () => 0;
    const savedLocal = Number(localStorage.getItem(positionKey(cid, aid)) || 0) || 0;
    let savedApi = 0;
    let destroyed = false;
    // reset end marker guard when activity changes (qualquer tipo)
    // reset end marker guard when activity changes (any type)
    endedMarkedRef.current = false;
    // pt-BR: Ao trocar de atividade, reseta flag de reprodução iniciada.
    // en-US: When switching activity, reset started playback flag.
    startedPlaybackRef.current = false;
    // pt-BR: Ao trocar de atividade, reseta estado visual de “Retomar”.
    // en-US: When switching activity, reset “Resume” visual state.
    setPlaybackExists(false);

    /**
     * persistPosition
     * pt-BR: Persiste posição localmente e tenta salvar na API.
     * en-US: Persists position locally and attempts to save via API.
     */
    /**
     * persistPosition
     * pt-BR: Persiste posição localmente e envia para API com `id_matricula` quando disponível.
     * en-US: Persists position locally and posts to API with `id_matricula` when available.
     */
    /**
     * persistPosition
     * pt-BR: Persiste posição localmente e envia para API com `id_matricula` quando disponível.
     * en-US: Persists position locally and posts to API with `id_matricula` when available.
     */
    /**
     * persistPosition
     * pt-BR: Persiste posição local (sempre) e envia ao backend de forma controlada
     *        por throttle (intervalo e delta mínimos). Usa flush em eventos críticos.
     * en-US: Persists local position (always) and posts to backend with throttling
     *        (interval and minimal delta). Flushes on critical events.
     */
    const intervalMs = 15000; // throttle interval for periodic sends
    const minDeltaSec = 3;    // minimal movement before sending again
    let lastSentAt = 0;
    let lastSentPosSec = 0;
    let sending = false;

    /**
     * persistPosition
     * pt-BR: Prioriza persistência na API; atualiza localStorage apenas após sucesso
     *        ou como fallback se a API falhar.
     * en-US: Prioritize API persistence; update localStorage only after success
     *        or as a fallback if the API fails.
     */
    const persistPosition = async (seconds: number, force: boolean = false) => {
      const now = Date.now();
      const movedEnough = Math.abs(Math.floor(seconds) - Math.floor(lastSentPosSec)) >= minDeltaSec;
      const intervalPassed = now - lastSentAt >= intervalMs;
      const shouldSend = force || (intervalPassed && movedEnough);
      if (!shouldSend || sending) return;
      if (completingActivityRef.current === String(aid)) return;

      try {
        sending = true;
        await progressService.savePlaybackPosition({
          course_id: cid,
          module_id: modules[mi]?.module_id ?? modules[mi]?.id,
          activity_id: aid,
          seconds: Math.floor(seconds),
          id_matricula: enrollmentId,
        });
        lastSentAt = now;
        lastSentPosSec = Math.floor(seconds);
        try { localStorage.setItem(positionKey(cid, aid), String(Math.floor(seconds))); } catch {}
      } catch (err) {
        const expiredInfo = extractAccessExpiredError(err);
        if (expiredInfo.isExpired) {
          if (!expiredNotifiedRef.current) {
            expiredNotifiedRef.current = true;
            toast({
              title: 'Acesso expirado',
              description: expiredInfo.message || 'O prazo de acesso desta matrícula expirou. Seu progresso não pôde ser salvo.',
              variant: 'destructive',
            });
          }
          onAccessExpired?.({
            validadeAcesso: expiredInfo.validadeAcesso,
            message: expiredInfo.message,
          });
          return;
        }
        // Fallback local se API falhar
        try { localStorage.setItem(positionKey(cid, aid), String(Math.floor(seconds))); } catch {}
      } finally {
        sending = false;
      }
    };

    /**
     * saveVideoProgressOnPause
     * pt-BR: Salva o progresso do vídeo especificamente em eventos de pausa.
     *        Executa apenas quando há segundos > 0 e para a atividade ativa.
     *        Usa persistência forçada para garantir envio imediato.
     * en-US: Saves video progress specifically on pause events.
     *        Runs only when seconds > 0 and for the active activity.
     *        Uses forced persistence to ensure immediate posting.
     */
    const saveVideoProgressOnPause = (seconds: number) => {
      try {
        const secs = Math.floor(Number(seconds) || 0);
        if (secs <= 0) return;
        if (String(activeActivityIdRef.current) !== String(aid)) return;
        persistPosition(secs, true);
      } catch {}
    };
    saveVideoProgressOnPauseRef.current = saveVideoProgressOnPause;

    /**
     * markCompleteAndAdvance
     * pt-BR: Marca a atividade atual como concluída e avança para a próxima.
     * en-US: Marks the current activity as completed and advances to the next.
     */
    /**
     * markCompleteAndAdvance
     * pt-BR: Marca a atividade como concluída e avança. Envia `seconds` como
     *        inteiro (Math.round); se a duração do player estiver 0, usa a
     *        duração declarada na atividade (duracao + unidade_duracao).
     * en-US: Marks the activity completed and advances. Sends `seconds` as a
     *        rounded integer; if player duration is 0, falls back to the
     *        activity-declared duration (duracao + unidade_duracao).
     */


    /**
     * markCompleteForReading
     * pt-BR: Marca atividade (leitura/arquivo) como concluída sem avançar, usando
     *        a duração declarada da atividade (se disponível).
     * en-US: Marks reading/file activity as completed without advancing, using
     *        the activity-declared duration (if available).
     */
    /**
     * markCompleteForReading
     * pt-BR: Marca leitura/arquivo como concluída e, após sucesso, mostra um toast
     *        e aguarda um pequeno atraso antes de avançar para a próxima atividade.
     * en-US: Marks reading/file as completed and, upon success, shows a toast
     *        and waits a short delay before advancing to the next activity.
     */
    const markCompleteForReading = async (secondsToSend: number) => {
      // pt-BR: Garante que o handler só execute para a atividade ativa.
      // en-US: Ensure handler runs only for the active activity.
      if (String(activeActivityIdRef.current) !== String(aid)) return;
      if (endedMarkedRef.current) return;
      endedMarkedRef.current = true;
      const sid = String(aid);
      const wasCompleted = completedIds.has(sid) || completedIds.has(aid);
      completingActivityRef.current = sid;
      try {
        const id = aid;
        setActivityCompletionLocal(id, true);
        await progressService.toggleActivityCompletion({
          course_id: cid,
          module_id: modules[mi]?.module_id ?? modules[mi]?.id,
          activity_id: id,
          completed: true,
          seconds: Math.round(Number(secondsToSend || 0) || 0),
          id_matricula: enrollmentId,
        });
        fetchCurriculum();
        // pt-BR: Feedback visual e pequeno atraso antes de avançar (uma vez),
        //        indo para a próxima NÃO concluída.
        // en-US: Visual feedback and small delay before advancing (single),
        //        going to the next NOT completed.
        toast({ title: 'Concluído', description: 'Avançando para a próxima atividade…' });
        setTimeout(() => {
          navigateToNextUncompleted();
        }, 500);
      } catch (err) {
        setActivityCompletionLocal(aid, wasCompleted);
        endedMarkedRef.current = false;
        handleProgressWriteError(err, 'Não foi possível salvar a conclusão desta atividade. Tente novamente.');
      } finally {
        if (completingActivityRef.current === sid) {
          completingActivityRef.current = null;
        }
      }
    };

    // fetch API position once (reused by YouTube onReady and early playback state)
    const earlyPositionPromise = progressService
      .getPlaybackPosition(cid, aid, enrollmentId)
      .then((apiRes) => {
        savedApi = Number(apiRes?.seconds || 0) || 0;
        setPlaybackExists(Boolean(apiRes?.exists === true));
        return apiRes;
      })
      .catch(() => null);

    /**
     * initYouTube
     * pt-BR: Inicializa o YT.Player e salva posição a cada segundo enquanto tocando.
     * en-US: Initializes YT.Player and saves position every second while playing.
     */
    /**
     * initYouTube
     * pt-BR: Inicializa o YT.Player em um contêiner <div> usando videoId, com handlers de pausa.
     * en-US: Initializes YT.Player in a <div> container using videoId, with pause handlers.
     */
    const initYouTube = async (container: HTMLDivElement, videoId: string) => {
      await loadYouTubeAPI();
      if (destroyed) return;
      const YT = (window as any).YT;

      // pt-BR: O construtor do YT.Player substitui o elemento DOM passado por um <iframe>.
      // Se passarmos o elemento gerenciado diretamente pelo React, ao desmontar/atualizar o React
      // tenta executar parent.removeChild no elemento substituído/destacado e lança:
      // "NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node."
      // Para evitar isso, criamos um elemento filho dinâmico dentro de container e passamos ele para o YT.Player.
      container.innerHTML = '';
      const ytTarget = document.createElement('div');
      ytTarget.className = 'w-full h-full';
      container.appendChild(ytTarget);

      const player = new YT.Player(ytTarget, {
        videoId,
        playerVars: {
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: async () => {
            try {
              // pt-BR: Reutiliza a chamada antecipada de posição para evitar requisições duplicadas.
              // en-US: Reuse early position fetch to avoid duplicate HTTP requests.
              await earlyPositionPromise;
            } catch {}
            const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
              ? Number(lastProgressRef.current?.seconds || 0) || 0
              : 0;
            // pt-BR: Prioriza API > localStorage > último progresso (pedido do usuário).
            // en-US: Prefer API > localStorage > last progress (user request).
            const startAt = savedApi || savedLocal || lastSecs || 0;
            if (startAt > 0) player.seekTo(startAt, true);
            // pt-BR: Tenta obter a duração total quando pronto.
            // en-US: Try to get total duration when ready.
            try { durationRef.current = Number(player.getDuration?.() || 0) || durationRef.current; } catch {}
            // pt-BR: Define função de tempo atual para flush.
            // en-US: Set current time getter for flush.
            getCurrentTimeRef.current = () => { try { return Number(player.getCurrentTime?.() || 0) || 0; } catch { return 0; } };
          },
          onStateChange: (ev: any) => {
            // 1 = PLAYING, 2 = PAUSED, 0 = ENDED
            if (ev?.data === YT.PlayerState.PLAYING) {
              // pt-BR: Não salva periodicamente; apenas em pausa.
              // en-US: Do not save periodically; only on pause.
              // pt-BR: Marca que a reprodução já iniciou para permitir persistência futura.
              // en-US: Mark playback as started to allow future persistence.
              startedPlaybackRef.current = true;
              try { durationRef.current = Number(player.getDuration?.() || 0) || durationRef.current; } catch {}
            } else if (ev?.data === YT.PlayerState.PAUSED) {
              // pt-BR: Ao pausar, envia posição atual para API imediatamente.
              // en-US: On pause, immediately send current position to the API.
              try {
                const t = Number(player.getCurrentTime() || 0) || 0;
                // pt-BR: Usa função dedicada para pausa.
                // en-US: Use dedicated pause function.
                saveVideoProgressOnPause(t);
              } catch {}
            } else if (ev?.data === YT.PlayerState.ENDED) {
              // pt-BR: Ao terminar o vídeo, marcar conclusão no servidor e avançar.
              // en-US: On video end, mark completion on server and advance.
              // pt-BR: Guarda: execute apenas para a atividade ativa.
              // en-US: Guard: run only for the active activity.
              if (String(activeActivityIdRef.current) !== String(aid)) return;
              if (String(activeActivityIdRef.current) !== String(aid)) return;
              markCompleteAndAdvance();
            }
          },
        },
      });
      // Limpeza ao trocar atividade
      const prevCleanup = playerCleanupRef.current;
      playerCleanupRef.current = () => {
        try { player.destroy?.(); } catch {}
        try { container.innerHTML = ''; } catch {}
        try { prevCleanup?.(); } catch {}
      };
    };

    /**
     * initVimeo
     * pt-BR: Inicializa o player do Vimeo usando o SDK oficial (@vimeo/player),
     *        retomando posição, salvando progresso e avançando ao término.
     * en-US: Initializes Vimeo player using the official SDK (@vimeo/player),
     *        resuming position, saving progress, and auto-advancing on end.
     */
    const initVimeo = async (el: HTMLIFrameElement) => {
      try {
        const PlayerMod = await import('@vimeo/player');
        const Player = PlayerMod.default as any;
        const player = new Player(el);
        // pt-BR: Define função de tempo atual baseada na última posição conhecida.
        // en-US: Set current time getter based on last known position.
        getCurrentTimeRef.current = () => Number(lastKnownTimeRef.current || 0) || 0;

        // Retoma a posição quando o player estiver carregado
        player.on('loaded', async () => {
          try {
            const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
              ? Number(lastProgressRef.current?.seconds || 0) || 0
              : 0;
            // pt-BR: Prioriza API > localStorage > último progresso (pedido do usuário).
            // en-US: Prefer API > localStorage > last progress (user request).
            const startAt = savedApi || savedLocal || lastSecs || 0;
            if (startAt > 0) await player.setCurrentTime(startAt);
          } catch {}
        });

        // Atualiza duração e última posição conhecida (não salva periodicamente)
        player.on('timeupdate', (data: any) => {
          const seconds = Number(data?.seconds || 0) || 0;
          const duration = Number(data?.duration || 0) || 0;
          lastKnownTimeRef.current = seconds;
          // pt-BR: Marca reprodução iniciada após avançar pelo menos 1 segundo.
          // en-US: Mark playback started after advancing at least 1 second.
          if (seconds > 0) startedPlaybackRef.current = true;
          if (duration > 0) durationRef.current = duration;
          // pt-BR: Não conclui em timeupdate; conclusão apenas em 'ended'.
          // en-US: Do not complete on timeupdate; completion only on 'ended'.
        });

        /**
         * pause handler
         * pt-BR: Ao pausar, envia imediatamente a posição atual para a API (garante persistência).
         * en-US: On pause, immediately send current position to the API (ensures persistence).
         */
        player.on('pause', (data: any) => {
          const seconds = Number(data?.seconds || 0) || 0;
          // pt-BR: Usa função dedicada para pausa.
          // en-US: Use dedicated pause function.
          saveVideoProgressOnPause(seconds);
        });

        // pt-BR: Marca reprodução iniciada ao receber evento de play.
        // en-US: Mark playback started on play event.
        try { player.on?.('play', () => { startedPlaybackRef.current = true; }); } catch {}

        // Avança automaticamente ao término
        player.on('ended', async () => {
          // pt-BR: Guarda: execute apenas para a atividade ativa.
          // en-US: Guard: run only for the active activity.
          if (String(activeActivityIdRef.current) !== String(aid)) return;
          if (!endedMarkedRef.current) {
            endedMarkedRef.current = true;
            const sid = String(aid);
            const wasCompleted = completedIds.has(sid) || completedIds.has(aid);
            completingActivityRef.current = sid;
            try {
              const id = aid;
              setActivityCompletionLocal(id, true);
              await progressService.toggleActivityCompletion({
                course_id: cid,
                module_id: modules[mi]?.module_id ?? modules[mi]?.id,
                activity_id: id,
                completed: true,
                seconds: Math.round(Number(durationRef.current || 0) || 0),
                id_matricula: enrollmentId,
              });
              fetchCurriculum();
              // pt-BR: Avança para a próxima NÃO concluída apenas após sucesso
              // en-US: Advance to next NOT completed only after success
              navigateToNextUncompleted();
            } catch (err) {
              setActivityCompletionLocal(aid, wasCompleted);
              endedMarkedRef.current = false;
              handleProgressWriteError(err, 'Não foi possível salvar a conclusão do vídeo. Tente novamente.');
            } finally {
              if (completingActivityRef.current === sid) {
                completingActivityRef.current = null;
              }
            }
          }
        });

        // Limpeza ao trocar atividade
        const prevCleanup = playerCleanupRef.current;
        playerCleanupRef.current = () => {
          try { player.unload?.(); } catch {}
          try { player.off?.('timeupdate'); player.off?.('ended'); player.off?.('loaded'); player.off?.('pause'); } catch {}
          try { prevCleanup?.(); } catch {}
        };
      } catch {
        // Fallback: postMessage (mantém compatibilidade). Usa 'ended' no lugar de 'finish'.
        const target = el.contentWindow;
        if (!target) return;
        const onMessage = (e: MessageEvent) => {
          if (!e || !e.data) return;
          try {
            const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
            if (data?.event === 'ready') {
              const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
                ? Number(lastProgressRef.current?.seconds || 0) || 0
                : 0;
              // pt-BR: Prioriza API > localStorage > último progresso (pedido do usuário).
              // en-US: Prefer API > localStorage > last progress (user request).
              const startAt = savedApi || savedLocal || lastSecs || 0;
              if (startAt > 0) target.postMessage({ method: 'setCurrentTime', value: startAt }, '*');
              target.postMessage({ method: 'addEventListener', value: 'timeupdate' }, '*');
              target.postMessage({ method: 'addEventListener', value: 'ended' }, '*');
              // pt-BR: Alguns embeds usam 'finish' em vez de 'ended'. Ouça ambos.
              // en-US: Some embeds use 'finish' instead of 'ended'. Listen to both.
              target.postMessage({ method: 'addEventListener', value: 'finish' }, '*');
              // pt-BR: Ouve 'pause' para persistir posição imediatamente.
              // en-US: Listen to 'pause' to persist position immediately.
              target.postMessage({ method: 'addEventListener', value: 'pause' }, '*');
              // pt-BR: Ouve 'play' para marcar reprodução iniciada.
              // en-US: Listen to 'play' to mark playback started.
              target.postMessage({ method: 'addEventListener', value: 'play' }, '*');
              // pt-BR: Define função de tempo atual baseada na última posição conhecida.
              // en-US: Set current time getter based on last known position.
              getCurrentTimeRef.current = () => Number(lastKnownTimeRef.current || 0) || 0;
            } else if (data?.event === 'timeupdate') {
              const seconds = Number(data?.data?.seconds || 0) || 0;
              const duration = Number(data?.data?.duration || 0) || 0;
              lastKnownTimeRef.current = seconds;
              if (seconds > 0) startedPlaybackRef.current = true;
              if (duration > 0) durationRef.current = duration;
              // pt-BR: Não conclui em timeupdate; conclusão apenas em 'ended' ou 'finish'.
              // en-US: Do not complete on timeupdate; completion only on 'ended' or 'finish'.
            } else if (data?.event === 'pause') {
              const seconds = Number(data?.data?.seconds || 0) || 0;
              // pt-BR: Usa função dedicada para pausa.
              // en-US: Use dedicated pause function.
              saveVideoProgressOnPause(seconds);
            } else if (data?.event === 'play') {
              startedPlaybackRef.current = true;
            } else if (data?.event === 'ended' || data?.event === 'finish') {
              // pt-BR: Guarda: execute apenas para a atividade ativa.
              // en-US: Guard: run only for the active activity.
              if (String(activeActivityIdRef.current) !== String(aid)) return;
              if (!endedMarkedRef.current) {
                endedMarkedRef.current = true;
                (async () => {
                  const sid = String(aid);
                  const wasCompleted = completedIds.has(sid) || completedIds.has(aid);
                  completingActivityRef.current = sid;
                  try {
                    const id = aid;
                    setActivityCompletionLocal(id, true);
                    await progressService.toggleActivityCompletion({
                      course_id: cid,
                      module_id: modules[mi]?.module_id ?? modules[mi]?.id,
                      activity_id: id,
                      completed: true,
                      seconds: Math.round(Number(durationRef.current || 0) || 0),
                      id_matricula: enrollmentId,
                    });
                    fetchCurriculum();
                    // pt-BR: Avança para a próxima NÃO concluída apenas após sucesso
                    // en-US: Advance to next NOT completed only after success
                    navigateToNextUncompleted();
                  } catch (err) {
                    setActivityCompletionLocal(aid, wasCompleted);
                    endedMarkedRef.current = false;
                    handleProgressWriteError(err, 'Não foi possível salvar a conclusão do vídeo. Tente novamente.');
                  } finally {
                    if (completingActivityRef.current === sid) {
                      completingActivityRef.current = null;
                    }
                  }
                })();
              }
            }
          } catch {}
        };
        window.addEventListener('message', onMessage);
        target.postMessage({ method: 'addEventListener', value: 'ready' }, '*');
        const prevCleanup = playerCleanupRef.current;
        playerCleanupRef.current = () => { window.removeEventListener('message', onMessage); try { prevCleanup?.(); } catch {} };
      }
    };

    // Reuse early API position promise to update initial playback time
    (async () => {
      try {
        await earlyPositionPromise;
        const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
          ? Number(lastProgressRef.current?.seconds || 0) || 0
          : 0;
        const startAt = savedApi || savedLocal || lastSecs || 0;
        setCurrentPlaybackStartTime(startAt);
      } catch {
        const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
          ? Number(lastProgressRef.current?.seconds || 0) || 0
          : 0;
        setCurrentPlaybackStartTime(savedLocal || lastSecs || 0);
      }
    })();

    // Decide qual player inicializar (YouTube/Vimeo via iframe, ou HTML5 para MP4)
    const iframeEl = iframeRef.current;
    const videoEl = html5VideoRef.current;
    const provider = getActivityProvider(a);
    const activityUrl = getActivityUrl(a);
    const ytId = provider === 'youtube' ? getYouTubeIdFromAnyUrl(activityUrl) : '';

    // Inicialização por provedor
    if (provider === 'youtube') {
      const container = youtubeContainerRef.current;
      if (container && ytId) initYouTube(container, ytId);
    } else if (provider === 'vimeo') {
      if (iframeEl) initVimeo(iframeEl);
    }

    // pt-BR: Atividades de leitura/arquivo — marcam conclusão apenas se
    //        o tempo de abertura atingir a duração declarada; se não houver
    //        duração, não marcam conclusão.
    // en-US: Reading/file activities — mark completed only if open time
    //        reaches the declared duration; if no duration, do not mark.
    {
      const typeStr = getType(a);
      const readingLike = isDocument(a) || typeStr.includes('leitura') || isLink(a);
      const hasVideo = isVideo(a);
      const requiredSecs = Math.round(Number(toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration))) || 0);
      if (readingLike && !hasVideo && !isQuiz(a) && requiredSecs > 0) {
        const startAtMs = Date.now();
        const tickMs = 1000;
        let intervalId: any = null;
        // pt-BR: Inicializa contador visual de tempo restante
        // en-US: Initialize visual remaining time counter
        try { setReadingRemaining(requiredSecs); } catch {}
        const startInterval = () => {
          if (intervalId) return;
          intervalId = setInterval(() => {
            if (destroyed) { clearInterval(intervalId); return; }
            const elapsedSec = Math.floor((Date.now() - startAtMs) / 1000);
            try { setReadingRemaining(Math.max(requiredSecs - elapsedSec, 0)); } catch {}
            if (elapsedSec >= requiredSecs && !endedMarkedRef.current) {
              clearInterval(intervalId);
              markCompleteForReading(requiredSecs);
            }
          }, tickMs);
        };
        startInterval();
        const prevCleanup = playerCleanupRef.current;
        playerCleanupRef.current = () => {
          if (intervalId) { clearInterval(intervalId); intervalId = null; }
          try { setReadingRemaining(0); } catch {}
          try { prevCleanup?.(); } catch {}
        };
      }
    }

    // Inicialização para HTML5 <video> (MP4)
    if (videoEl) {
      const onLoaded = () => {
        const lastSecs = String(lastProgressRef.current?.activityId) === String(aid)
          ? Number(lastProgressRef.current?.seconds || 0) || 0
          : 0;
        // pt-BR: Prioriza API > localStorage > último progresso (pedido do usuário).
        // en-US: Prefer API > localStorage > last progress (user request).
        const startAt = savedApi || savedLocal || lastSecs || 0;
        try { if (startAt > 0) videoEl.currentTime = startAt; } catch {}
        try { durationRef.current = Number(videoEl.duration || 0) || durationRef.current; } catch {}
      };
      // pt-BR: Atualiza referências de tempo e duração sem persistir continuamente.
      // en-US: Update time and duration refs without continuous persistence.
      const onTimeUpdate = () => {
        try {
          const current = Number(videoEl.currentTime || 0) || 0;
          lastKnownTimeRef.current = current;
          const duration = Number(videoEl.duration || 0) || 0;
          if (duration > 0) durationRef.current = duration;
          // Salvaguarda de conclusão próxima ao fim
          // if (duration > 0 && current >= duration - 1 && !endedMarkedRef.current) {
          //   markCompleteAndAdvance();
          // }
        } catch {}
      };
      // pt-BR: Define função de tempo atual para flush global.
      // en-US: Set current time getter for global flush.
      getCurrentTimeRef.current = () => { try { return Number(videoEl.currentTime || 0) || 0; } catch { return 0; } };
      // pt-BR: Ao pausar, persiste imediatamente a posição atual na API.
      // en-US: On pause, immediately persist current position to the API.
      const onPausePersist = () => {
        try {
          const pos = Number(videoEl.currentTime || 0) || 0;
          // pt-BR: Usa função dedicada para pausa.
          // en-US: Use dedicated pause function.
          saveVideoProgressOnPause(pos);
        } catch {}
      };
      const onPlayStarted = () => { startedPlaybackRef.current = true; };
      const onEnded = () => {
        // pt-BR: Guarda: execute apenas para a atividade ativa.
        // en-US: Guard: run only for the active activity.
        if (String(activeActivityIdRef.current) !== String(aid)) return;
        if (!endedMarkedRef.current) {
          endedMarkedRef.current = true;
          (async () => {
            const sid = String(aid);
            const wasCompleted = completedIds.has(sid) || completedIds.has(aid);
            completingActivityRef.current = sid;
            try {
              const id = aid;
              setActivityCompletionLocal(id, true);
              await progressService.toggleActivityCompletion({
                course_id: cid,
                module_id: modules[mi]?.module_id ?? modules[mi]?.id,
                activity_id: id,
                completed: true,
                seconds: Math.round(Number(durationRef.current || 0) || 0),
                id_matricula: enrollmentId,
              });
              fetchCurriculum();
              // pt-BR: Avança para a próxima NÃO concluída apenas após sucesso
              // en-US: Advance to next NOT completed only after success
              navigateToNextUncompleted();
            } catch (err) {
              setActivityCompletionLocal(aid, wasCompleted);
              endedMarkedRef.current = false;
              handleProgressWriteError(err, 'Não foi possível salvar a conclusão do vídeo. Tente novamente.');
            } finally {
              if (completingActivityRef.current === sid) {
                completingActivityRef.current = null;
              }
            }
          })();
        }
      };
      videoEl.addEventListener('loadedmetadata', onLoaded);
      videoEl.addEventListener('timeupdate', onTimeUpdate);
      videoEl.addEventListener('pause', onPausePersist);
      videoEl.addEventListener('play', onPlayStarted);
      videoEl.addEventListener('ended', onEnded);
      const prevCleanup = playerCleanupRef.current;
      playerCleanupRef.current = () => {
        videoEl.removeEventListener('loadedmetadata', onLoaded);
        videoEl.removeEventListener('timeupdate', onTimeUpdate);
        videoEl.removeEventListener('pause', onPausePersist);
        videoEl.removeEventListener('play', onPlayStarted);
        videoEl.removeEventListener('ended', onEnded);
        try { prevCleanup?.(); } catch {}
      };
    }

    // pt-BR: Salvamento periódico removido para evitar sobrecarga. Salva apenas no pause.
    // en-US: Periodic saving removed to avoid overload. Saves only on pause.


    return () => { destroyed = true; playerCleanupRef.current?.(); };
  }, [currentActivity, course, modules]);

  /**
   * getModuleTotalSeconds
   * pt-BR: Soma duração das atividades do módulo; se vazio, usa duração do módulo.
   * en-US: Sums activities durations; if empty, uses module duration.
   */
  function getModuleTotalSeconds(m: any) {
    const activities: any[] = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
    const sumActs = activities.reduce((acc, a) => acc + toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration)), 0);
    if (sumActs > 0) return sumActs;
    return toSeconds(m?.duration ?? 0, String(m?.tipo_duracao ?? '').toLowerCase());
  }




  /**
   * handleRequestCertificate
   * pt-BR: Abre o dialog de preview do certificado genérico.
   * en-US: Opens the generic certificate preview dialog.
   */
  function handleRequestCertificate() {
    if (!enrollmentId) {
      toast({ title: 'Matrícula inválida', description: 'Não foi possível identificar sua matrícula.', variant: 'destructive' } as any);
      return;
    }
    const eligibility = getCertificateEligibility(course?.config, courseProgressPercent, false);
    if (!eligibility.showButton) {
      return;
    }
    if (!eligibility.isEligible) {
      toast({
        title: 'Certificado ainda bloqueado',
        description: `Conclua pelo menos ${eligibility.requiredPercent}% do curso para liberar seu certificado (progresso atual: ${courseProgressPercent}%).`,
      } as any);
      return;
    }
    setShowCertDialog(true);
  }

  /**
   * handleDownloadCertificate
   * pt-BR: Gera o PDF do certificado genérico no front-end com jsPDF,
   *        com layout idêntico ao portal de administração.
   * en-US: Generates the generic certificate PDF using jsPDF,
   *        with the same layout as the admin portal.
   */
  async function handleDownloadCertificate() {
    if (!enrollmentId) return;
    setGeneratingCert(true);
    try {
      let studentName = 'Aluno';
      let studentId: string | undefined;
      try {
        const userData = JSON.parse(localStorage.getItem('user_data') || '{}');
        studentName = userData?.name || userData?.nome || (course as any)?._studentName || 'Aluno';
        studentId = userData?.id ? String(userData.id) : undefined;
      } catch {
        studentName = (course as any)?._studentName || 'Aluno';
      }
      const source = await generateCertificatePdf({
        enrollmentId,
        studentId,
        studentName,
        courseTitle: (course?.titulo || course?.nome || 'Curso') as string,
        workloadLabel: (course as any)?.duracao
          ? `${(course as any).duracao} ${(course as any).unidade_duracao || 'hrs'}`
          : (courseTotalLabel || '---'),
        source: 'student_portal',
      });

      toast({
        title: 'Certificado gerado',
        description: source === 'custom'
          ? 'Download iniciado com sucesso.'
          : 'Seu certificado foi baixado com sucesso.',
      });
      setShowCertDialog(false);
    } catch (err: any) {
      toast({
        title: 'Falha ao gerar certificado',
        description: String(err?.message || 'Tente novamente mais tarde.'),
        variant: 'destructive',
      } as any);
    } finally {
      setGeneratingCert(false);
    }
  }

  /**
   * readActivityFromUrl effect
   * pt-BR: Lê `?activity=<id>` apenas se presente na URL inicial (intenção do usuário).
   * en-US: Reads `?activity=<id>` only if present in the initial URL (user intent).
   */
  const initialActivityParamRef = useRef<string | null>(null);
  const urlSelectionAppliedRef = useRef<boolean>(false);
  useEffect(() => {
    try {
      const params = new URLSearchParams(location.search);
      if (initialActivityParamRef.current === null) {
        initialActivityParamRef.current = params.get('activity');
      }
      const aidParam = params.get('activity');
      if (!initialActivityParamRef.current || urlSelectionAppliedRef.current) return;
      if (String(aidParam || '') !== String(initialActivityParamRef.current || '')) return;
      const idx = filteredActivities.findIndex((a) => String(getActivityId(a, a?._moduleIndex, a?._activityIndex)) === String(aidParam));
      if (idx >= 0) {
        selectionIntentRef.current = 'user';
        setCurrentIndex(idx);
        autoSelectOnceRef.current = true;
        urlSelectionAppliedRef.current = true;
      }
    } catch {}
  }, [location.search, filteredActivities]);

  useEffect(() => {
    // pt-BR: Pré-carrega do localStorage para feedback imediato
    // en-US: Preload from localStorage for immediate feedback
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const asStrings = Array.isArray(parsed) ? parsed.map((v: any) => String(v)) : [];
        setCompletedIds(new Set(asStrings));
      }
    } catch {}
    
    const schedule = (cb: () => void) => {
      try {
        const ric = (window as any).requestIdleCallback as undefined | ((fn: any, opts?: any) => void);
        if (typeof ric === 'function') ric(cb, { timeout: 2000 }); else setTimeout(cb, 0);
      } catch {
        setTimeout(cb, 0);
      }
    };
    schedule(fetchCurriculum);
  }, [storageKey, courseId, enrollmentId]);
  /**
   * autoSkipOnAutoSelection
   * pt-BR: Mantém o auto-skip ATIVO somente quando a seleção é automática.
   *        Se a atividade atual estiver concluída e a intenção for 'auto',
   *        avança para a próxima não concluída. Se a intenção for 'user',
   *        mantém a atividade selecionada para revisão.
   * en-US: Keeps auto-skip ACTIVE only for automatic selections. If the
   *        current activity is completed and intent is 'auto', advances to the
   *        next not-completed. If intent is 'user', keeps the selection to
   *        allow review.
   */
  useEffect(() => {
    const a: any = currentActivity;
    if (!a) return;
    const mi = a?._moduleIndex; const ai = a?._activityIndex;
    const aid = getActivityId(a, mi, ai);
    const isCompleted = completedIds.has(String(aid));
    if (!isCompleted) return;
    if (selectionIntentRef.current === 'user') return; // Não auto-pular se usuário escolheu
    // pt-BR: Avança apenas para a primeira atividade imediatamente após a atual.
    // en-US: Advance only to the first activity immediately after the current.
    const nextIdx = currentIndex + 1;
    if (nextIdx < filteredActivities.length) {
      selectionIntentRef.current = 'auto';
      setCurrentIndex(nextIdx);
    }
  }, [currentActivity, currentIndex, filteredActivities, completedIds]);

  /**
   * initialAutoPick effect
   * pt-BR: Quando a página abre SEM `?activity=`, usa `completedIds` (local/API)
   *        e posições salvas para selecionar automaticamente: primeiro "Retomar"
   *        (seconds > 0 e não concluído) ou a primeira não concluída. Não marca
   *        `autoSelectOnceRef` aqui, permitindo que a resposta da API ajuste
   *        posteriormente, evitando travar na primeira atividade.
   * en-US: When the page opens WITHOUT `?activity=`, use `completedIds` (local/API)
   *        and saved positions to auto-select: first "Resume" (seconds > 0 and
   *        not completed) or the first not-completed. Does not set
   *        `autoSelectOnceRef` here, allowing the API response to refine later,
   *        avoiding locking to the first activity.
   */
  useEffect(() => {
    try {
      const params = new URLSearchParams(location.search);
      const aidParam = params.get('activity');
      if (aidParam) return; // explicit URL selection → user intent elsewhere
      if (autoSelectOnceRef.current) return; // already picked by API/initial URL
      if (!filteredActivities?.length) return;

      // 1) Pick first activity with saved seconds (Resume) and not completed
      let pickIndex = -1;
      for (let i = 0; i < filteredActivities.length; i++) {
        const a = filteredActivities[i];
        const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
        const sid = String(id);
        let secs = 0;
        try {
          const posRaw = localStorage.getItem(positionKey(courseId, sid));
          secs = Number(posRaw || 0) || 0;
        } catch {}
        const hasResume = secs > 0;
        const isDone = completedIds.has(sid);
        if (hasResume && !isDone) { pickIndex = i; break; }
      }

      // 2) Fallback to first not-completed (using completedIds from local/API)
      if (pickIndex < 0) {
        for (let i = 0; i < filteredActivities.length; i++) {
          const a = filteredActivities[i];
          const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
          if (!completedIds.has(String(id))) { pickIndex = i; break; }
        }
      }

      if (pickIndex >= 0) {
        selectionIntentRef.current = 'auto';
        setCurrentIndex(pickIndex);
        // Nota: não definimos autoSelectOnceRef aqui para permitir ajuste pela API
      }
    } catch {}
  }, [filteredActivities, location.search, completedIds, courseId]);

  /**
   * completedSummaryText
   * pt-BR: Texto de resumo de concluídas, no formato "X de Y assistidas".
   * en-US: Completed summary text, formatted as "X of Y watched".
   */
  const completedSummaryText = useMemo(() => {
    try {
      const total = filteredActivities.length;
      if (!total) return '';
      const count = filteredActivities.reduce((acc, a) => {
        const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
        return completedIds.has(String(id)) ? acc + 1 : acc;
      }, 0);
      return `${count} de ${total} assistidas`;
    } catch {
      return '';
    }
  }, [filteredActivities, completedIds]);
// (perf) evita logs em produção

  /**
   * courseProgressPercent
   * pt-BR: Percentual de progresso total do curso (todas as atividades).
   * en-US: Total course progress percentage (all activities).
   */
  const courseProgressPercent = useMemo(() => {
    try {
      const total = flatActivities.length;
      if (!total) return 0;
      const count = flatActivities.reduce((acc, a: any) => {
        const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
        return completedIds.has(String(id)) ? acc + 1 : acc;
      }, 0);
      return Math.round((count / total) * 100);
    } catch {
      return 0;
    }
  }, [flatActivities, completedIds]);

  /**
   * certificateAllowed
   * pt-BR: Regra de liberação do certificado configurada no curso.
   *        'inicio' libera desde o início; 'percentual' exige o percentual
   *        mínimo de consumo definido no curso (padrão: 100%).
   * en-US: Certificate release rule configured on the course.
   *        'inicio' unlocks from the start; 'percentual' requires the minimum
   *        consumption percent set on the course (default: 100%).
   */
  const certEligibility = useMemo(
    () => getCertificateEligibility(course?.config, courseProgressPercent, false),
    [course?.config, courseProgressPercent]
  );
  const showCertificateButton = certEligibility.showButton;
  const certificateAllowed = certEligibility.isEligible;

  useEffect(() => {
    setCertBannerDismissed(false);
    certQueryParamHandledRef.current = false;
    if (certInitEnrollmentRef.current !== enrollmentId) {
      certInitEnrollmentRef.current = undefined;
      prevCertAllowedRef.current = null;
    }
  }, [enrollmentId]);

  useEffect(() => {
    if (!enrollmentId || progressLoading) return;
    if (certInitEnrollmentRef.current !== enrollmentId) {
      certInitEnrollmentRef.current = enrollmentId;
      prevCertAllowedRef.current = certificateAllowed;
      return;
    }
    if (prevCertAllowedRef.current === false && certificateAllowed && showCertificateButton) {
      const storageKey = `cert_auto_prompt_${enrollmentId}`;
      let alreadyPrompted = false;
      try {
        alreadyPrompted = sessionStorage.getItem(storageKey) === '1';
      } catch {}
      if (!alreadyPrompted) {
        try {
          sessionStorage.setItem(storageKey, '1');
        } catch {}
        setShowCertDialog(true);
        toast({
          title: 'Parabéns! Seu certificado foi liberado!',
          description: 'Você atingiu o progresso necessário e já pode baixar seu certificado em PDF.',
        } as any);
      }
    }
    prevCertAllowedRef.current = certificateAllowed;
  }, [enrollmentId, progressLoading, certificateAllowed, showCertificateButton, toast]);

  useEffect(() => {
    if (certQueryParamHandledRef.current || !enrollmentId || !showCertificateButton || !certificateAllowed) return;
    const params = new URLSearchParams(location.search || '');
    if (params.get('cert') === '1') {
      certQueryParamHandledRef.current = true;
      setShowCertDialog(true);
    }
  }, [location.search, enrollmentId, showCertificateButton, certificateAllowed]);

  const allowManualCompletion = (course?.config?.permitir_conclusao_manual ?? 's') !== 'n';

  /**
   * toggleCompleted
   * pt-BR: Alterna conclusão e persiste em localStorage e API. Envia `seconds`
   *        como inteiro; se a duração do player estiver 0, usa a duração
   *        declarada da atividade (duracao + unidade_duracao) como fallback.
   * en-US: Toggles completion and persists to localStorage and API. Sends
   *        `seconds` as an integer; if player duration is 0, falls back to the
   *        activity-declared duration (duracao + unidade_duracao).
   */
  const toggleCompleted = async (a: any, mi: number, ai: number) => {
    if (!allowManualCompletion) return;
    const id = a?.id ?? a?.activity_id ?? `${mi}-${ai}`;
    const sid = String(id);
    const wasCompleted = completedIds.has(sid) || completedIds.has(id);
    const nowCompleted = !wasCompleted;
    setActivityCompletionLocal(id, nowCompleted);
    completingActivityRef.current = sid;
    try {
      const metaSecs = Math.round(Number(toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration))) || 0);
      const playerSecs = Math.round(Number(durationRef.current || 0) || 0);
      const secondsPayload = playerSecs || metaSecs || 0;
      await progressService.toggleActivityCompletion({
        course_id: courseId,
        module_id: modules[mi]?.module_id ?? modules[mi]?.id,
        activity_id: id,
        completed: nowCompleted,
        // pt-BR: Duração total (player ou fallback da atividade), arredondada.
        // en-US: Total duration (player or activity fallback), rounded.
        seconds: secondsPayload,
        // pt-BR: Envia id_matricula quando disponível para controle de frequência.
        // en-US: Sends id_matricula when available for attendance.
        id_matricula: enrollmentId,
      });
    } catch (err) {
      setActivityCompletionLocal(id, wasCompleted);
      handleProgressWriteError(err, 'Não foi possível atualizar o status de conclusão. Tente novamente.');
    } finally {
      if (completingActivityRef.current === sid) {
        completingActivityRef.current = null;
      }
    }
  };

  /**
   * navigatePrev / navigateNext
   * pt-BR: Controles de navegação (Anterior / Próximo).
   * en-US: Navigation controls (Previous / Next).
   */
  /**
   * navigatePrev / navigateNext
   * pt-BR: Navega com intenção automática (mantém auto-skip ativo).
   * en-US: Navigates with automatic intent (keeps auto-skip active).
   */
  const navigatePrev = () => {
    selectionIntentRef.current = 'auto';
    setCurrentIndex((i) => Math.max(0, i - 1));
  };
  const navigateNext = () => {
    selectionIntentRef.current = 'auto';
    setCurrentIndex((i) => Math.min(filteredActivities.length - 1, i + 1));
  };

  /**
   * navigateToNextUncompleted
   * pt-BR: Avança para a próxima atividade NÃO concluída, percorrendo o currículo
   *        a partir da atividade atual. Usa `progressMap` (API) quando disponível
   *        e cai para `completedIds` (localStorage/API) como fallback. Define a
   *        intenção como 'user' para evitar auto-pulos em cadeia.
   * en-US: Advances to the next NOT completed activity, scanning the curriculum
   *        from the current activity. Uses `progressMap` (API) when available
   *        and falls back to `completedIds` (localStorage/API). Sets intent to
   *        'user' to avoid chained auto-skips.
   */
  const navigateToNextUncompleted = () => {
    try {
      if (!filteredActivities?.length) return;
      const start = currentIndex + 1;
      for (let i = start; i < filteredActivities.length; i++) {
        const a: any = filteredActivities[i];
        const id = a?.id ?? a?.activity_id ?? `${a?._moduleIndex}-${a?._activityIndex}`;
        const sid = String(id);
        const isCompleted = completedIds.has(sid);
        if (!isCompleted) {
          selectionIntentRef.current = 'user';
          setCurrentIndex(i);
          return;
        }
      }
      // Fallback: se não houver próxima não concluída, avança uma posição.
      if (start < filteredActivities.length) {
        selectionIntentRef.current = 'user';
        setCurrentIndex(start);
      }
    } catch {}
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top bar: search + progress */}
      {/**
       * compactTopBar
       * pt-BR: Reduz paddings e gaps no mobile para evitar espaços excessivos
       *        e aproveitar melhor a área de conteúdo.
       * en-US: Reduce paddings and gaps on mobile to avoid excessive spacing
       *        and make better use of the content area.
       */}
      <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md text-foreground border-b px-2 py-1.5 md:px-3 md:py-2.5">
        {/* Mobile Header Row */}
        <div className="flex md:hidden items-center justify-between gap-1 w-full">
          <div className="flex items-center gap-1 min-w-0">
            <Button
              variant="secondary"
              size="sm"
              className="h-8 px-1.5 min-[395px]:px-2 text-xs font-semibold gap-1 shadow-sm shrink-0"
              onClick={() => setMobileSidebarOpen(true)}
              title="Abrir atividades"
            >
              <Folder className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>Aulas</span>
              <Badge variant="outline" className="hidden min-[395px]:inline-flex h-4 px-1 text-[10px]">{filteredActivities.length}</Badge>
            </Button>

            {!mobileSearchOpen && (
              <Button
                variant={showGrades ? "default" : "outline"}
                size="sm"
                onClick={() => setShowGrades(!showGrades)}
                title="Meu Desempenho"
                className="h-8 px-1.5 min-[395px]:px-2 text-xs gap-1 shrink-0"
              >
                <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                <span>Notas</span>
              </Button>
            )}

            {!mobileSearchOpen && showCertificateButton && (
              <Button
                variant={certificateAllowed && enrollmentId ? "default" : "outline"}
                size="sm"
                className={
                  certificateAllowed && enrollmentId
                    ? "h-8 px-1.5 min-[395px]:px-2 text-xs gap-1 shrink-0 bg-amber-500 hover:bg-amber-600 text-white border border-amber-600 font-bold shadow-sm"
                    : "h-8 px-1.5 min-[395px]:px-2 text-xs gap-1 shrink-0 text-muted-foreground"
                }
                onClick={handleRequestCertificate}
                disabled={generatingCert}
                title={
                  certificateAllowed && enrollmentId
                    ? "Baixar certificado em PDF"
                    : `Certificado libera com ${certEligibility.requiredPercent}%`
                }
              >
                <Award
                  className={`h-3.5 w-3.5 shrink-0 ${
                    certificateAllowed && enrollmentId ? "text-white" : "text-amber-600/70"
                  }`}
                />
                {certificateAllowed && enrollmentId ? (
                  <span>{generatingCert ? '...' : 'Certificado'}</span>
                ) : (
                  <span className="hidden min-[380px]:inline">Certificado</span>
                )}
              </Button>
            )}

            {!mobileSearchOpen && onToggleFocusMode && (
              <Button
                variant={isFocusMode ? "default" : "outline"}
                size="sm"
                className="h-8 w-7 p-0 text-xs shrink-0"
                onClick={onToggleFocusMode}
                title={isFocusMode ? "Sair do modo foco" : "Modo foco (expandir tela)"}
              >
                {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {mobileSearchOpen ? (
              <div className="flex items-center gap-1">
                <Input
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    selectionIntentRef.current = 'auto';
                    setCurrentIndex(0);
                  }}
                  placeholder="Buscar aula..."
                  className="w-24 h-7 text-xs px-2"
                  autoFocus
                />
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setMobileSearchOpen(false)}>
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="sm" className="h-8 w-7 p-0" onClick={() => setMobileSearchOpen(true)} title="Buscar">
                <Search className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            )}

            <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium pl-1 border-l">
              <span className="font-bold text-foreground text-xs">{courseProgressPercent}%</span>
              <div className="hidden min-[430px]:block w-10 h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary transition-all duration-300" style={{ width: `${courseProgressPercent}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Header Row */}
        <div className="hidden md:flex items-center gap-2">
          {isFocusMode && (
            <div className="flex items-center gap-2 pr-2 border-r max-w-xs shrink-0">
              <span className="font-bold text-sm truncate" title={course?.titulo || course?.title || 'Curso'}>
                {course?.titulo || course?.title || 'Curso'}
              </span>
            </div>
          )}
          <div>
            <Input
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                selectionIntentRef.current = 'auto';
                setCurrentIndex(0);
              }}
              placeholder="Buscar conteúdo..."
              className={isFocusMode ? "w-[160px] lg:w-[220px] h-9" : "w-[220px] lg:w-[280px] h-9"}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={showGrades ? "default" : "secondary"}
              size="sm"
              onClick={() => setShowGrades(!showGrades)}
              title="Meu Desempenho"
              className="gap-2 h-9"
            >
               <GraduationCap className="h-4 w-4" />
               <span>Notas</span>
            </Button>
            <Button
              title={showSidebar ? 'Esconder painel lateral' : 'Mostrar painel lateral'}
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 items-center justify-center"
              onClick={() => setShowSidebar((v) => !v)}
            >
              {showSidebar ? (<ChevronLeft className="h-3.5 w-3.5" />) : (<ChevronRight className="h-3.5 w-3.5" />)}
            </Button>
            {showCertificateButton && (
            <Button
              variant={certificateAllowed && enrollmentId ? "default" : "outline"}
              size="sm"
              className={
                certificateAllowed && enrollmentId
                  ? "h-9 px-3 whitespace-nowrap bg-amber-600 hover:bg-amber-700 text-white font-semibold shadow-sm"
                  : "h-9 px-3 whitespace-nowrap text-muted-foreground"
              }
              onClick={handleRequestCertificate}
              disabled={generatingCert}
              title={!enrollmentId ? 'Matrícula não identificada'
                : (certEligibility.requirement === 'inicio'
                    ? 'Gerar certificado em PDF'
                    : (!certificateAllowed
                        ? `Consuma ${certEligibility.requiredPercent}% do conteúdo para solicitar o certificado`
                        : 'Gerar certificado em PDF'))}
            >
              <Award className={`h-3.5 w-3.5 mr-1 ${certificateAllowed && enrollmentId ? 'text-white' : 'text-amber-600/70'}`} />
              {generatingCert ? 'Gerando…' : (certificateAllowed && enrollmentId ? 'Baixar Certificado' : 'Certificado')}
            </Button>
            )}
            <Button
              title={collapseInactiveModules ? "Mostrar todos os módulos expandidos" : "Ativar modo sanfona (manter apenas o módulo ativo aberto)"}
              variant={collapseInactiveModules ? "outline" : "secondary"}
              size="sm"
              className="h-9 gap-1 font-semibold text-xs"
              onClick={() => {
                setCollapseInactiveModules((prev) => {
                  const next = !prev;
                  if (!next) {
                    // Ao mostrar todos, garante que nenhum módulo esteja recolhido individualmente
                    setCollapsedModules({});
                  }
                  return next;
                });
              }}
            >
              {collapseInactiveModules ? (
                <><ChevronDown className="h-3.5 w-3.5 mr-1" /> Expandir todos</>
              ) : (
                <><ChevronUp className="h-3.5 w-3.5 mr-1" /> Focar no ativo (Sanfona)</>
              )}
            </Button>
            {onToggleFocusMode && (
              <Button
                variant={isFocusMode ? "default" : "outline"}
                size="sm"
                className="h-9 gap-1.5 font-semibold text-xs"
                onClick={onToggleFocusMode}
                title={isFocusMode ? "Sair do modo foco nos estudos" : "Modo foco nos estudos (expandir para tela cheia e ocultar cabeçalhos externos)"}
              >
                {isFocusMode ? (
                  <><Minimize2 className="h-3.5 w-3.5" /> Normal</>
                ) : (
                  <><Maximize2 className="h-3.5 w-3.5 text-primary" /> Modo Foco</>
                )}
              </Button>
            )}
          </div>
          {progressLoading && (
            <span className="flex items-center gap-1 text-[11px] md:text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> sincronizando…
            </span>
          )}
          <span className="ml-auto flex items-center gap-2 text-xs md:text-sm">
           {courseTotalLabel && (
             <span className="px-2 py-[2px] rounded-full bg-muted text-muted-foreground">
               {courseTotalLabel}
             </span>
           )}
           <span className="px-2 py-[2px] rounded-full bg-muted text-muted-foreground">
             {progressText}
           </span>
           {completedSummaryText && (
             <span className="px-2 py-[2px] rounded-full bg-muted text-muted-foreground">
               {completedSummaryText}
             </span>
           )}
           <span className="flex items-center gap-2">
             <div className="w-16 md:w-24 h-1.5 md:h-2 bg-muted rounded overflow-hidden">
               <div className="h-full bg-primary" style={{ width: `${courseProgressPercent}%` }} />
             </div>
             <span className="text-xs">{courseProgressPercent}%</span>
           </span>
          </span>
        </div>
      </div>

      {/* Mobile Drawer: activities list */}
      <Drawer open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <DrawerContent className="max-h-[85vh]">
          <DrawerHeader className="border-b pb-4">
            <DrawerTitle className="text-center flex items-center justify-center gap-2">
              <Folder className="h-5 w-5 text-primary" />
              Atividades do Curso
            </DrawerTitle>
          </DrawerHeader>
          {showCertificateButton && (
            <div className="px-4 pt-3 pb-2 border-b bg-amber-50/60 dark:bg-amber-950/20">
              {certificateAllowed && enrollmentId ? (
                <Button
                  size="sm"
                  className="w-full bg-amber-500 hover:bg-amber-600 text-white font-bold gap-2 shadow-sm"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    handleRequestCertificate();
                  }}
                >
                  <Award className="h-4 w-4 shrink-0" />
                  Certificado liberado — Baixar PDF
                </Button>
              ) : (
                <p className="text-xs text-center text-muted-foreground font-medium">
                  Progresso: <strong className="text-foreground">{courseProgressPercent}%</strong> • Certificado libera com <strong className="text-foreground">{certEligibility.requiredPercent}%</strong>
                </p>
              )}
            </div>
          )}
          <div className="p-4 overflow-y-auto">
            {modules.map((m: any, mi: number) => {
              const title = m?.titulo || m?.title || m?.name || `Módulo ${mi + 1}`;
              const activities: any[] = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
              const isCurrentModule = Boolean(currentActivity && mi === (currentActivity as any)._moduleIndex);
              const activeAccordionMod = expandedModuleIndex ?? (currentActivity ? (currentActivity as any)._moduleIndex : 0);
              const isExpanded = collapseInactiveModules ? (mi === activeAccordionMod) : !Boolean(collapsedModules[mi]);
              const showActivities = isExpanded;
              
              return (
                <div key={`mobile-sidebar-mod-${mi}`} className="mb-4">
                  <button
                    className={`w-full font-bold text-sm mb-2 flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${isCurrentModule ? 'bg-primary/10 text-primary border border-primary/20' : 'hover:bg-muted bg-muted/30'}`}
                    onClick={() => {
                      if (collapseInactiveModules) {
                        setExpandedModuleIndex(prev => (prev === mi ? null : mi));
                      } else {
                        setCollapsedModules(prev => ({ ...prev, [mi]: !Boolean(prev[mi]) }));
                      }
                    }}
                  >
                    {!showActivities ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                    <Folder className="h-4 w-4 shrink-0" />
                    <span className="line-clamp-1 flex-1 text-left">{title}</span>
                    <Badge variant={isCurrentModule ? "default" : "outline"} className="shrink-0">{activities.length}</Badge>
                  </button>
                  {showActivities && (
                    <div className="px-3 mb-3 text-sm prose prose-sm max-w-none text-muted-foreground" dangerouslySetInnerHTML={{ __html: String(m?.description || m?.descricao || '') }} />
                  )}
                  {showActivities && (
                    <ul className="space-y-2 ml-2 border-l-2 border-muted pl-3">
                      {activities.map((a: any, ai: number) => {
                        const atitle = a?.titulo || a?.title || a?.name || `Atividade ${ai + 1}`;
                        const durationLabel = getDurationLabel(a);
                        
                        // pt-BR: Determina se a atividade corresponde ao filtro de busca atual.
                        const term = searchTerm.trim().toLowerCase();
                        if (term) {
                          const t = String(atitle).toLowerCase();
                          const d = String(a?.descricao || a?.description || '').toLowerCase();
                          if (!t.includes(term) && !d.includes(term)) return null;
                        }

                        const idVal = a?.id ?? a?.activity_id ?? `${mi}-${ai}`;
                        const sid = String(idVal);
                        const isCompleted = completedIds.has(sid);
                        
                        // Check if active
                        const currentSid = currentActivity ? String(currentActivity?.id ?? currentActivity?.activity_id ?? `${currentActivity?._moduleIndex}-${currentActivity?._activityIndex}`) : '';
                        const isActive = sid === currentSid;

                        const typeIcon = isVideo(a) ? <Play className="h-4 w-4" /> : isDocument(a) ? <FileText className="h-4 w-4" /> : isLink(a) ? <LinkIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />;

                        const pm = progressMap[sid];
                        const resumeSecs = !isCompleted && pm && pm.seconds > 0 ? pm.seconds : 0;

                        return (
                          <li key={`mobile-sidebar-${mi}-${ai}`} className={`group rounded-2xl border transition-all duration-300 ${isActive ? 'bg-primary/5 border-primary shadow-sm ring-1 ring-primary/20' : 'bg-background hover:border-muted-foreground/30 hover:shadow-md'}`}>
                            <div className="flex items-center justify-between p-4 gap-3">
                              <button
                                className="flex-1 text-left flex items-start gap-4"
                                onClick={() => {
                                  // pt-BR: Encontra o índice global para navegação correta.
                                  const globalIdx = flatActivities.findIndex((fa: any) => {
                                    const faId = String(fa?.id ?? fa?.activity_id ?? `${fa?._moduleIndex}-${fa?._activityIndex}`);
                                    return faId === sid;
                                  });
                                  selectionIntentRef.current = 'user';
                                  setCurrentIndex(globalIdx >= 0 ? globalIdx : 0);
                                  setMobileSidebarOpen(false);
                                }}
                              >
                                <div className={`mt-1 shrink-0 h-10 w-10 rounded-xl flex items-center justify-center transition-colors ${isActive ? 'bg-primary text-white' : 'bg-muted text-muted-foreground'}`}>
                                  {typeIcon}
                                </div>
                                <div className="flex flex-col min-w-0 py-0.5">
                                  <div className={`text-[15px] leading-tight break-words font-black tracking-tight transition-colors ${isActive ? 'text-primary' : 'text-foreground group-hover:text-primary'}`}>
                                    {atitle}
                                  </div>
                                  <div className="flex items-center flex-wrap gap-2 mt-1.5">
                                    {durationLabel && (
                                      <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 flex items-center gap-1 bg-muted/50 px-2 py-0.5 rounded-full">
                                        <Clock className="h-3 w-3" /> {durationLabel}
                                      </span>
                                    )}
                                    {isCompleted && (
                                      <Badge className="bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/10 text-[9px] font-black uppercase tracking-widest px-2 py-0 border-none shadow-sm shadow-emerald-500/10 gap-1">
                                        <Check className="h-2.5 w-2.5" />
                                        Concluído
                                      </Badge>
                                    )}
                                    {!isCompleted && resumeSecs > 0 && (
                                      <Badge className="bg-indigo-500/10 text-indigo-600 hover:bg-indigo-500/10 text-[9px] font-black uppercase tracking-widest px-2 py-0 border-none shadow-sm shadow-indigo-500/10">
                                        Retomar {formatDuration(resumeSecs)}
                                      </Badge>
                                    )}
                                    {String(nextActivityId ?? '') === sid && (
                                      <Badge className="bg-amber-500/10 text-amber-600 hover:bg-amber-500/10 text-[9px] font-black uppercase tracking-widest px-2 py-0 border-none shadow-sm shadow-amber-500/10">
                                        Próxima
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              </button>
                              
                              {allowManualCompletion ? (
                                <button
                                  className={`h-10 w-10 shrink-0 flex items-center justify-center rounded-xl transition-all ${isCompleted ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'hover:bg-muted bg-muted/30 text-muted-foreground'}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleCompleted(a, mi, ai);
                                  }}
                                  title={isCompleted ? 'Marcar como não concluída' : 'Marcar como concluída'}
                                >
                                  {isCompleted ? <CircleCheck className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                                </button>
                              ) : isCompleted ? (
                                <div
                                  className="h-10 w-10 shrink-0 flex items-center justify-center rounded-xl bg-emerald-500 text-white shadow-lg shadow-emerald-500/20"
                                  title="Concluída"
                                >
                                  <CircleCheck className="h-5 w-5" />
                                </div>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </DrawerContent>
      </Drawer>

      {/* Main content: sidebar + viewer */}
      <div className="flex flex-1 overflow-hidden flex-col md:flex-row">
        {/* Sidebar */}
        {showSidebar && (
        <aside className="hidden md:block w-[320px] border-r overflow-y-auto p-2">
          {/* Barra de controle rápido do acordeão no topo da sidebar */}
          <div className="flex items-center justify-between pb-2 mb-2 px-1 border-b text-xs text-muted-foreground">
            <span className="font-semibold text-[11px] uppercase tracking-wider">Módulos ({modules.length})</span>
            <button
              type="button"
              onClick={() => {
                setCollapseInactiveModules((prev) => {
                  const next = !prev;
                  if (!next) {
                    setCollapsedModules({});
                  }
                  return next;
                });
              }}
              className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1"
              title={collapseInactiveModules ? "Expandir todos os módulos" : "Recolher e focar apenas no módulo ativo"}
            >
              {collapseInactiveModules ? (
                <><ChevronDown className="h-3 w-3" /> Abrir todos</>
              ) : (
                <><ChevronUp className="h-3 w-3" /> Fechar inativos</>
              )}
            </button>
          </div>
          {modules.map((m: any, mi: number) => {
            const title = m?.titulo || m?.title || m?.name || `Módulo ${mi + 1}`;
            const activities: any[] = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
            const isCurrent = Boolean(currentActivity && mi === (currentActivity as any)._moduleIndex);
            const activeAccordionMod = expandedModuleIndex ?? (currentActivity ? (currentActivity as any)._moduleIndex : 0);
            const isExpanded = collapseInactiveModules ? (mi === activeAccordionMod) : !Boolean(collapsedModules[mi]);
            const showActivities = isExpanded;
            return (
              <div key={`sidebar-mod-${mi}`} className="mb-3">
                <button
                  className="w-full font-semibold text-sm mb-2 flex items-center gap-2 px-2 py-1 rounded hover:bg-muted text-left"
                  title={!showActivities ? 'Mostrar atividades do módulo' : 'Recolher atividades do módulo'}
                  onClick={() => {
                    if (collapseInactiveModules) {
                      setExpandedModuleIndex(prev => (prev === mi ? null : mi));
                    } else {
                      setCollapsedModules(prev => ({ ...prev, [mi]: !Boolean(prev[mi]) }));
                    }
                  }}
                >
                  {!showActivities ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronUp className="h-4 w-4" />
                  )}
                  <Folder className="h-4 w-4" />
                  <span className="line-clamp-1 break-words flex-1">{title}</span>
                  {(() => {
                    /**
                     * pt-BR: Badge com total de atividades; tempo total via tooltip.
                     * en-US: Activity-count badge; total time via tooltip.
                     */
                    const totalSecs = getModuleTotalSeconds(m);
                    const label = totalSecs ? formatDuration(totalSecs) : '';
                    const totalCount = activities.length;
                    return (
                      <Badge variant="outline" className="shrink-0" title={label || undefined}>{totalCount}</Badge>
                    );
                  })()}
                </button>
                {showActivities && (
                  <div className="px-3 mb-3 text-sm prose prose-sm max-w-none text-muted-foreground" dangerouslySetInnerHTML={{ __html: String(m?.description || m?.descricao || '') }} />
                )}
                {showActivities && (
                <ul className="space-y-2">
                  {activities.map((a: any, ai: number) => {
                    const atitle = a?.titulo || a?.title || a?.name || `Atividade ${ai + 1}`;
                    const durationLabel = getDurationLabel(a);
                    // pt-BR: Determina se a atividade corresponde ao filtro de busca atual.
                    // en-US: Determines if the activity matches the current search filter.
                    const term = searchTerm.trim().toLowerCase();
                    const matches = (() => {
                      if (!term) return true;
                      const t = String(atitle).toLowerCase();
                      const mt = String(title).toLowerCase();
                      return t.includes(term) || mt.includes(term);
                    })();
                    if (!matches) return null;

                    // pt-BR: Índice no array filtrado para navegação correta.
                    // en-US: Index within filtered list for correct navigation.
                    const globalIdx = filteredActivities.findIndex((fa) => fa._moduleIndex === mi && fa._activityIndex === ai);
                    const isActive = globalIdx === currentIndex;
                    const typeIcon = (() => {
                      if (isVideo(a)) return <Play className="h-4 w-4 text-muted-foreground" />;
                      if (isDocument(a)) return <FileText className="h-4 w-4 text-muted-foreground" />;
                      if (isLink(a)) return <LinkIcon className="h-4 w-4 text-muted-foreground" />;
                      return <FileText className="h-4 w-4 text-muted-foreground" />;
                    })();
                    return (
                      <li
                        key={`sidebar-act-${mi}-${ai}`}
                        className={`group flex items-center justify-between p-3 rounded-2xl border transition-all duration-300 ${isActive ? 'bg-primary/5 border-primary shadow-sm ring-1 ring-primary/20' : 'bg-background hover:border-muted-foreground/30 hover:shadow-md'}`}
                      >
                        <button
                          className="text-left flex-1 flex items-center gap-3"
                          onClick={() => {
                            // pt-BR: Clique direto do usuário — manter revisão sem auto-skip.
                            // en-US: Direct user click — keep review without auto-skip.
                            selectionIntentRef.current = 'user';
                            setCurrentIndex(globalIdx >= 0 ? globalIdx : 0);
                          }}
                        >
                          <div className={`shrink-0 h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${isActive ? 'bg-primary text-white' : 'bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary'}`}>
                            {typeIcon}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className={`text-[13px] leading-tight break-words font-black tracking-tight transition-colors ${isActive ? 'text-primary' : 'text-slate-600 dark:text-slate-400 group-hover:text-primary'}`}>{atitle}</div>
                            {durationLabel && (
                              <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/50 mt-1 flex items-center gap-1">
                                <Clock className="h-2.5 w-2.5" />
                                {durationLabel}
                              </div>
                            )}
                          </div>
                        </button>
                        {(() => {
                          // console.log('a', a);
                          const idVal = a?.id ?? a?.activity_id ?? `${mi}-${ai}`;
                          const sid = String(idVal);
                          const isCompleted = completedIds.has(String(idVal));
                          const pm = progressMap[sid];
                          const resumeSecs = !isCompleted && pm && pm.seconds > 0 ? pm.seconds : 0;
                          return (
                            <div className="flex items-center gap-2">
                              {isCompleted && (
                                <span className="text-xs px-2 py-0.5 rounded bg-green-100 text-green-700">Concluído</span>
                              )}
                              {!isCompleted && resumeSecs > 0 && (
                                <span className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700">Retomar {formatDuration(resumeSecs)}</span>
                              )}
                              {String(nextActivityId ?? '') === sid && (
                                <span className="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-700">Próxima</span>
                              )}
                              {allowManualCompletion ? (
                                <button
                                  className="p-1 rounded hover:bg-muted"
                                  title={isCompleted ? 'Marcar como não concluída' : 'Marcar como concluída'}
                                  onClick={() => toggleCompleted(a, mi, ai)}
                                >
                                  <Check className={`h-4 w-4 ${isCompleted ? 'text-green-600' : 'text-muted-foreground'}`} />
                                </button>
                              ) : isCompleted ? (
                                <Check className="h-4 w-4 text-green-600" />
                              ) : null}
                            </div>
                          );
                        })()}
                      </li>
                    );
                  })}
                </ul>
                )}
              </div>
            );
          })}
        </aside>
        )}

        {/* Viewer */}
        {/**
         * compactViewerWrapper
         * pt-BR: Em mobile remove bordas/sombras para economizar espaço,
         *        reduz padding interno e amplia a área do player.
         * en-US: On mobile remove borders/shadows to save space, reduce inner
         *        padding and expand the player area.
         */}
        <main className="flex-1 overflow-y-auto p-1 md:p-4 pb-20 md:pb-4">
          {showCertificateButton && certificateAllowed && enrollmentId && !certBannerDismissed && (
            <div className="mb-3 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50 to-emerald-50 dark:from-amber-950/40 dark:via-amber-950/20 dark:to-emerald-950/30 dark:border-amber-800/70 p-3.5 md:p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="h-10 w-10 rounded-full bg-amber-500/15 dark:bg-amber-500/25 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Award className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm md:text-base font-bold text-amber-950 dark:text-amber-100 leading-tight">
                      {courseProgressPercent >= 100
                        ? 'Parabéns! Você concluiu o curso!'
                        : 'Seu certificado já está liberado!'}
                    </p>
                    <p className="text-xs md:text-sm text-amber-800/90 dark:text-amber-200/80 mt-0.5">
                      Toque no botão para baixar seu certificado oficial em PDF.
                    </p>
                    <div className="mt-2.5 md:hidden">
                      <Button
                        size="sm"
                        disabled={generatingCert}
                        onClick={handleRequestCertificate}
                        className="w-full bg-amber-500 hover:bg-amber-600 text-white font-bold gap-2 shadow-sm"
                      >
                        {generatingCert ? (
                          <><Loader2 className="h-4 w-4 animate-spin" /> Gerando PDF...</>
                        ) : (
                          <><Award className="h-4 w-4" /> Baixar Certificado</>
                        )}
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    disabled={generatingCert}
                    onClick={handleRequestCertificate}
                    className="hidden md:inline-flex bg-amber-500 hover:bg-amber-600 text-white font-bold gap-1.5 shadow-sm"
                  >
                    {generatingCert ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> Gerando PDF...</>
                    ) : (
                      <><Award className="h-4 w-4" /> Baixar Certificado</>
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-amber-800/70 hover:text-amber-950 hover:bg-amber-200/40 dark:text-amber-200/70"
                    onClick={() => setCertBannerDismissed(true)}
                    title="Fechar aviso"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          <Card className="border-0 shadow-none md:border md:shadow-sm md:rounded-lg">
            <CardContent className="p-2 md:p-4 space-y-3 md:space-y-4 pt-2 md:pt-4">

              {showGrades ? (
                 <div className="space-y-4">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-xl font-bold">Meu Desempenho</h2>
                        <Button variant="outline" size="sm" onClick={() => setShowGrades(false)}>Voltar para aula</Button>
                    </div>
                    <Card className="border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20">
                      <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 font-semibold text-sm text-foreground">
                            <Award className="h-4 w-4 text-amber-600 shrink-0" />
                            <span>Progresso & Certificado</span>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            <strong className="text-foreground">{courseProgressPercent}% concluído</strong>
                            {completedSummaryText ? ` • ${completedSummaryText}` : ''}
                          </p>
                          {showCertificateButton && !certificateAllowed && (
                            <p className="text-xs text-muted-foreground">
                              Conclua pelo menos {certEligibility.requiredPercent}% do curso para liberar o certificado (faltam {certEligibility.remainingPercent}%).
                            </p>
                          )}
                        </div>
                        {showCertificateButton && certificateAllowed && enrollmentId && (
                          <Button
                            size="sm"
                            disabled={generatingCert}
                            onClick={handleRequestCertificate}
                            className="w-full sm:w-auto bg-amber-500 hover:bg-amber-600 text-white font-bold gap-2 shadow-sm shrink-0"
                          >
                            {generatingCert ? (
                              <><Loader2 className="h-4 w-4 animate-spin" /> Gerando PDF...</>
                            ) : (
                              <><Award className="h-4 w-4" /> Baixar Certificado em PDF</>
                            )}
                          </Button>
                        )}
                      </CardContent>
                    </Card>
                    {modules.map((m: any, idx: number) => {
                        const acts = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
                        // Improved quiz detection logic
                        const gradedActs = acts.filter((a:any) => {
                            const type = String(a?.tipo_atividade || a?.type_activities || a?.tipo || a?.post_type || '').toLowerCase();
                            const isQuizType = type.includes('quiz') || type.includes('prova');
                            const hasMinScore = a?.quiz_config?.min_score !== undefined;
                            const hasRecordedScore = a?.config && typeof a.config.score !== 'undefined';
                            return isQuizType || hasMinScore || hasRecordedScore;
                        });
                        
                        if (gradedActs.length === 0) return null;
                        
                        return (
                            <Card key={idx} className="mb-4 bg-card/50">
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-base">{m.titulo}</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <div className="space-y-2">
                                        {gradedActs.map((a:any, i:number) => {
                                            const score = a?.config?.score;
                                            const minScore = Number(a?.quiz_config?.min_score || 0);
                                            const hasScore = score !== undefined && score !== null;
                                            const passed = hasScore ? Number(score) >= minScore : false;
                                            
                                            // Robust title fallback
                                            const atitle = a?.titulo || a?.title || a?.name || `Atividade` ;
                                            
                                            // Status logic
                                            const hasAnswers = a?.config?.answers && Object.keys(a.config.answers).length > 0;
                                            
                                            return (
                                                <React.Fragment key={i}>
                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-muted/20 p-3 rounded gap-2">
                                                        <div>
                                                            <div className="font-medium">{atitle}</div>
                                                            <div className="text-xs text-muted-foreground">Mínimo para aprovação: {minScore}%</div>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            {hasScore ? (
                                                                <Badge variant={passed ? 'default' : 'destructive'} className={passed ? 'bg-green-600 hover:bg-green-700' : ''}>
                                                                    {score}% {passed ? 'Aprovado' : 'Reprovado'}
                                                                </Badge>
                                                            ) : (
                                                                <Badge variant={hasAnswers ? "secondary" : "outline"} className={hasAnswers ? "bg-blue-100 text-blue-700 hover:bg-blue-200 border-blue-200" : ""}>
                                                                    {hasAnswers ? 'Em Andamento' : 'Pendente'}
                                                                </Badge>
                                                            )}
                                                            
                                                            <Button 
                                                                variant="ghost" 
                                                                size="sm" 
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setExpandedDetails(prev => ({...prev, [i]: !prev[i]}))}
                                                            >
                                                                {expandedDetails[i] ? 'Ocultar Detalhes' : 'Ver Detalhes'}
                                                            </Button>
                                                        </div>
                                                    </div>
                                                    {/* Detail View */}
                                                    {expandedDetails[i] && (
                                                        <QuizGradeDetail activity={a} />
                                                    )}
                                                </React.Fragment>
                                            )
                                        })}
                                    </div>
                                </CardContent>
                            </Card>
                        )
                    })}
                    {modules.every((m:any) => {
                         const acts = Array.isArray(m?.atividades || m?.activities) ? (m?.atividades || m?.activities) : [];
                         return !acts.some((a:any) => {
                            const type = String(a?.tipo_atividade || a?.type_activities || a?.tipo || a?.post_type || '').toLowerCase();
                            const isQuizType = type.includes('quiz') || type.includes('prova');
                            return isQuizType || a?.quiz_config?.min_score !== undefined;
                         });
                    }) && (
                        <div className="text-center py-10 text-muted-foreground">
                            <GraduationCap className="h-10 w-10 mx-auto mb-3 opacity-20" />
                            <p>Nenhuma atividade avaliativa encontrada neste curso.</p>
                        </div>
                    )}
                 </div>
              ) : currentActivity ? (
                <>
                  {/* Player area */}
                  <div className={`rounded-md md:rounded-lg overflow-hidden ${isVideo(currentActivity as any) ? 'aspect-video bg-black' : 'bg-white'}`}>
                    {(() => {
                      const a = currentActivity;
                      const title = String(a?.titulo || a?.title || a?.name || '');
                      const desc = String(a?.descricao || a?.description || '');
                      const url = getActivityUrl(a);
                      const content = a?.conteudo || a?.content || '';
                      if (isVideo(a)) {
                        const mi = a._moduleIndex; const ai = a._activityIndex;
                        const aid = getActivityId(a, mi, ai);
                        const cid = course?.id ?? course?.course_id ?? course?.token ?? 'course';
                        const playerId = `player-${cid}-${mi}-${ai}-${aid}`;
                        const lowerUrl = String(url || '').toLowerCase();
                        const isYouTubeEmbed = lowerUrl.includes('youtube.com/embed');
                        const isVimeoEmbed = lowerUrl.includes('player.vimeo.com/video');
                        const isMp4 = lowerUrl.endsWith('.mp4');
                        if (isYouTubeEmbed) {
                          // pt-BR: YouTube via API — usa contêiner <div> para YT.Player.
                          // en-US: YouTube via API — use <div> container for YT.Player.
                          return (
                            <div
                              ref={youtubeContainerRef}
                              id={playerId}
                              key={playerId}
                              className="w-full h-full"
                            />
                          );
                        }
                        if (isVimeoEmbed) {
                          const embedWithApi = url ? buildVideoEmbedUrlWithApi(String(url), playerId) : '';
                          return embedWithApi ? (
                            <iframe
                              ref={iframeRef}
                              id={playerId}
                              key={playerId}
                              className="w-full h-full"
                              src={embedWithApi}
                              title={title}
                              loading="lazy"
                              referrerPolicy="strict-origin-when-cross-origin"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                              allowFullScreen
                            />
                          ) : (
                            <div className="flex items-center justify-center h-full text-white text-sm">Vídeo indisponível</div>
                          );
                        }
                        const isDirectOrR2Video = isMp4 || 
                          lowerUrl.endsWith('.webm') || 
                          lowerUrl.endsWith('.m4v') || 
                          lowerUrl.endsWith('.mov') || 
                          lowerUrl.includes('.m3u8') ||
                          lowerUrl.includes('.r2.dev') || 
                          lowerUrl.includes('r2.cloudflarestorage.com') ||
                          lowerUrl.includes('/videos/') ||
                          lowerUrl.includes('media/stream');

                        if (isDirectOrR2Video) {
                          return (
                            <CustomVideoPlayer
                              key={playerId}
                              src={String(url)}
                              title={title}
                              initialTime={currentPlaybackStartTime}
                              onPlay={() => {
                                startedPlaybackRef.current = true;
                              }}
                              onPause={(currentTime) => {
                                saveVideoProgressOnPauseRef.current(currentTime);
                              }}
                              onTimeUpdate={(currentTime, duration) => {
                                lastKnownTimeRef.current = currentTime;
                                if (duration > 0) durationRef.current = duration;
                                if (currentTime > 0) startedPlaybackRef.current = true;
                              }}
                              onEnded={() => {
                                if (String(activeActivityIdRef.current) !== String(aid)) return;
                                markCompleteAndAdvance();
                              }}
                            />
                          );
                        }
                        // Fallback para outros players em iframe
                        return (
                          <iframe
                            ref={iframeRef}
                            id={playerId}
                            key={playerId}
                            className="w-full h-full"
                            src={String(url)}
                            title={title}
                            loading="lazy"
                            referrerPolicy="strict-origin-when-cross-origin"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                            allowFullScreen
                          />
                        );
                      }
                      if (isDocument(a)) {
                        const docUrl = getActivityUrl(a);
                        return docUrl ? (
                          <div className="flex items-center justify-center h-full">
                            <a href={String(docUrl)} target="_blank" rel="noreferrer" className="text-primary underline bg-white px-3 py-2 rounded">Abrir documento</a>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center h-full text-white text-sm">Documento indisponível</div>
                        );
                      }
                      if (isLink(a)) {
                        const linkUrl = getActivityUrl(a);
                        return linkUrl ? (
                          <div className="flex items-center justify-center h-full">
                            <a href={String(linkUrl)} target="_blank" rel="noreferrer" className="text-primary underline bg-white px-3 py-2 rounded">Abrir link</a>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center h-full text-white text-sm">Link indisponível</div>
                        );
                      }
                      /**
                       * pt-BR: Conteúdo de leitura (HTML rich). Renderiza como HTML com classes de tipografia.
                       *        Faz fallback para descrição quando `content` vier vazio.
                       * en-US: Reading content (rich HTML). Renders as HTML with typography classes.
                       *        Falls back to description when `content` is empty.
                       */
                      const html = String(content || desc || '');
                      if (isQuiz(a)) {
                        return (
                          <div className="p-4 bg-background">
                            <QuizViewer 
                              activity={a}
                              initialState={(a as any).config || {}}
                              onProgressUpdate={(state) => {
                                 // Auto-save progress
                                 const cfg = (a as any).quiz_config || {};
                                 progressService.savePlaybackPosition({
                                    course_id: course?.id || course?.course_id || 0,
                                    module_id: a?._moduleIndex !== -1 ? (modules[a._moduleIndex]?.module_id ?? modules[a._moduleIndex]?.id) : undefined,
                                    activity_id: getActivityId(a, a._moduleIndex, a._activityIndex),
                                    seconds: 0,
                                    id_matricula: enrollmentId,
                                    config: { ...state, score: undefined } // Save intermediate state without score
                                  }).catch(() => {});
                              }}
                              onComplete={(score) => {
                                // Mark as complete only if score is enough
                                const cfg = (a as any).quiz_config || {};
                                const minScore = Number(cfg.min_score) || 0;
                                if (score >= minScore) {
                                  markCompleteAndAdvance(score);
                                } else {
                                  // pt-BR: Salva a nota mesmo reprovado, sem marcar como concluído.
                                  // en-US: Save grade even if failed, without marking as completed.
                                  progressService.savePlaybackPosition({
                                    course_id: course?.id || course?.course_id || 0,
                                    module_id: a?._moduleIndex !== -1 ? (modules[a._moduleIndex]?.module_id ?? modules[a._moduleIndex]?.id) : undefined,
                                    activity_id: getActivityId(a, a._moduleIndex, a._activityIndex),
                                    seconds: 0,
                                    id_matricula: enrollmentId,
                                    config: { score }
                                  }).then(() => {
                                      // pt-BR: Atualiza currículo para refletir nota reprovada.
                                      // en-US: Refresh curriculum to reflect failed grade.
                                      fetchCurriculum();
                                  }).catch(() => {});
                                }
                              }} 
                            />
                          </div>
                        );
                      }
                      if (!html.trim()) {
                        return (
                          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">Conteúdo indisponível</div>
                        );
                      }
                      return (
                        <div className="p-4 overflow-auto">
                          <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
                        </div>
                      );
                    })()}
                  </div>
                  {/*
                   * Title and Description
                   * pt-BR: Bloco de título da atividade e descrição.
                   *        Para vídeos, a descrição fica oculta por padrão e pode ser exibida sob demanda.
                   * en-US: Activity title and description block.
                   *        For videos, description is hidden by default and can be toggled.
                   */}
                  {!isQuiz(currentActivity) && (
                  <div>
                    {/**
                     * Title + Share Link
                     * pt-BR: Mostra o título e um botão para copiar a URL da atividade atual.
                     * en-US: Shows the title and a button to copy the current activity URL.
                     */}
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-semibold break-words line-clamp-2">
                        {String(currentActivity?.titulo || currentActivity?.title || currentActivity?.name || '')}
                      </h2>
                    </div>
                    {(() => {
                      // pt-BR: Selo "Concluído" quando a atividade atual consta em completedIds.
                      // en-US: "Completed" badge when current activity appears in completedIds.
                      const a: any = currentActivity;
                      const mi = a?._moduleIndex; const ai = a?._activityIndex;
                      const aid = getActivityId(a, mi, ai);
                      const isCompleted = completedIds.has(String(aid));
                      if (!isCompleted) return null;
                      return (
                        <span className="inline-block mt-1 text-xs px-2 py-1 rounded bg-green-100 text-green-700">Concluído</span>
                      );
                    })()}
                    {(() => {
                      /**
                       * pt-BR: Badge de tempo restante para leitura/arquivo com cores por urgência.
                       * en-US: Remaining time badge for reading/file with urgency colors.
                       */
                      const a: any = currentActivity;
                      const readingLike = isDocument(a) || isLink(a) || String(getType(a)).toLowerCase().includes('leitura');
                      const hasVideo = isVideo(a);
                      const requiredSecs = Math.round(Number(toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration))) || 0);
                      const mi = a?._moduleIndex; const ai = a?._activityIndex; const aid = getActivityId(a, mi, ai);
                      const isCompleted = completedIds.has(String(aid));
                      if (!readingLike || hasVideo || requiredSecs <= 0 || isCompleted) return null;
                      const label = readingRemaining > 0 ? `Concluir em ${formatDuration(readingRemaining)} / ${formatDuration(requiredSecs)}` : 'Pronto para concluir';
                      const urgencyCls = readingUrgencyClass(readingRemaining);
                      return (
                        <span className={`inline-flex items-center mt-1 ml-2 text-xs px-2 py-0.5 rounded ${urgencyCls}`}>
                          <Clock className="h-3.5 w-3.5 mr-1" />
                          {label}
                        </span>
                      );
                    })()}
                    {(() => {
                      /**
                       * pt-BR: Barra de progresso visual para leitura/arquivo (percentual de conclusão).
                       * en-US: Visual progress bar for reading/file (completion percentage).
                       */
                      const a: any = currentActivity;
                      const readingLike = isDocument(a) || isLink(a) || String(getType(a)).toLowerCase().includes('leitura');
                      const hasVideo = isVideo(a);
                      const requiredSecs = Math.round(Number(toSeconds(a?.duracao ?? a?.duration, String(a?.unidade_duracao ?? a?.type_duration))) || 0);
                      const mi = a?._moduleIndex; const ai = a?._activityIndex; const aid = getActivityId(a, mi, ai);
                      const isCompleted = completedIds.has(String(aid));
                      if (!readingLike || hasVideo || requiredSecs <= 0 || isCompleted) return null;
                      const pct = requiredSecs > 0 ? Math.min(100, Math.max(0, Math.round(((requiredSecs - readingRemaining) / requiredSecs) * 100))) : 0;
                      return (
                        <div className="mt-2 w-full max-w-sm">
                          {/*
                           * pt-BR: Linha de timer regressivo textual (restante / total), atualizada a cada segundo.
                           * en-US: Textual countdown line (remaining / total), updated each second.
                           */}
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-muted-foreground">
                            <span>Tempo restante: {formatDuration(Math.max(readingRemaining, 0))}</span>
                            <span>Total: {formatDuration(requiredSecs)}</span>
                          </div>
                          <div className="h-1 rounded bg-gray-200">
                            <div className="h-1 rounded bg-blue-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })()}
                    {(() => {
                      // pt-BR: Mostra um selo simples com o provedor do vídeo quando aplicável.
                      // en-US: Shows a simple badge with video provider when applicable.
                      const provider = getActivityProvider(currentActivity);
                      if (!isVideo(currentActivity as any) || provider === 'unknown') return null;
                      const label = provider === 'youtube' ? 'YouTube' : provider === 'vimeo' ? 'Vimeo' : provider === 'mp4' ? 'MP4' : '';
                      if (!label) return null;
                      return (
                        <span className="inline-block mt-1 text-xs px-2 py-1 rounded bg-muted text-muted-foreground">{label}</span>
                      );
                    })()}
                    {(() => {
                      /**
                       * pt-BR: Microbadge “Retomar” quando a API indica posição salva (exists: true).
                       * en-US: “Resume” microbadge shown when API indicates a saved position (exists: true).
                       */
                      if (!isVideo(currentActivity as any) || !playbackExists) return null;
                      // pt-BR: Não exibe "Retomar" se a atividade já estiver concluída.
                      // en-US: Do not show "Resume" if the activity is already completed.
                      const a: any = currentActivity;
                      const mi = a?._moduleIndex; const ai = a?._activityIndex;
                      const aid = getActivityId(a, mi, ai);
                      const isCompleted = completedIds.has(String(aid));
                      if (isCompleted) return null;
                      return (
                        <span className="inline-block mt-1 text-xs px-2 py-1 rounded bg-blue-100 text-blue-700">Retomar</span>
                      );
                    })()}
                    {(() => {
                      // pt-BR: Usa a descrição rica (HTML), quando disponível.
                      // en-US: Uses rich description (HTML), when available.
                      const descHtml = String(currentActivity?.descricao || currentActivity?.description || '');
                      if (!descHtml) return null;

                      // pt-BR: Para vídeos, mantém a descrição oculta por padrão e exibe via toggle.
                      // en-US: For videos, keep description hidden by default and show via toggle.
                      const isVideoActivity = isVideo(currentActivity as any);

                      if (isVideoActivity) {
                        return (
                          <VideoDescriptionToggle html={descHtml} />
                        );
                      }

                      // pt-BR: Outras atividades: evita duplicação se descrição == conteúdo já renderizado.
                      // en-US: Other activities: avoid duplication if description == content already rendered.
                      const contentHtml = String(currentActivity?.conteudo || currentActivity?.content || descHtml);
                      if (htmlEquals(descHtml, contentHtml)) return null;
                      return (
                        <div className="prose prose-sm max-w-none text-muted-foreground" dangerouslySetInnerHTML={{ __html: descHtml }} />
                      );
                    })()}
                  </div>
                  )}

                  {/* Navigation (Desktop) */}
                  {!isQuiz(currentActivity) && (
                  <div className="hidden md:flex items-center justify-between pt-2">
                    <Button variant="ghost" onClick={navigatePrev} disabled={currentIndex <= 0}>Anterior</Button>
                    <Button variant="ghost" onClick={navigateNext} disabled={currentIndex >= filteredActivities.length - 1}>Próximo</Button>
                  </div>
                  )}
                </>
              ) : (
                <div className="text-sm text-muted-foreground">Nenhuma atividade encontrada.</div>
              )}
            </CardContent>
          </Card>
          
          {/* pt-BR: Card de comentários da atividade atual (Oculto em Provas/Avaliações) */}
          {/* en-US: Comments card for current activity (Hidden during Quiz/Assessments) */}
          {!isQuiz(currentActivity) && (
          <Card className="mt-8 border-t-4 border-t-primary shadow-lg overflow-hidden">
            <CardHeader className="bg-muted/30 pb-4">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-primary/10 rounded-lg">
                  <Star className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-xl">Comentários da atividade</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    Mostramos apenas comentários aprovados. O seu passará por moderação antes de aparecer.
                  </p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="bg-muted/20 border rounded-2xl p-5 mb-8">
                <Label className="text-sm font-bold flex items-center gap-2 mb-3">
                  <Play className="h-4 w-4 text-primary" />
                  O que você achou desta aula?
                </Label>
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.slice(0, COMMENT_MAX))}
                  placeholder="Seu comentário ou dúvida..."
                  className="min-h-[120px] bg-background border-muted-foreground/20 focus-visible:ring-primary shadow-inner text-sm"
                />
                
                <div className="flex flex-col sm:flex-row sm:items-center justify-between mt-4 gap-4">
                  <div className="flex flex-col gap-2">
                    <Label className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Sua nota</Label>
                    <StarRating value={rating} onChange={setRating} />
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <div className="text-[10px] text-muted-foreground text-right">
                      <div className={draft.trim().length >= COMMENT_MIN ? 'text-green-600 font-bold' : ''}>
                        {draft.trim().length} / {COMMENT_MAX} caracteres
                      </div>
                      <div>Mínimo de {COMMENT_MIN}</div>
                    </div>
                    
                    <Button
                      size="lg"
                      className="px-8 shadow-md hover:shadow-lg transition-all"
                      onClick={() => createMutation.mutate(draft.trim())}
                      disabled={createMutation.isPending || !draft.trim() || !currentActivityKeyForComments || draft.trim().length < COMMENT_MIN || rating < 1}
                    >
                      {createMutation.isPending ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Publicando...
                        </>
                      ) : 'Publicar Comentário'}
                    </Button>
                  </div>
                </div>
              </div>

              <Separator className="mb-8" />

              <div className="space-y-4">
                {commentsQuery.isLoading ? (
                  <div className="flex flex-col items-center py-10 gap-3 text-muted-foreground">
                    <Loader2 className="h-8 w-8 animate-spin" />
                    <span className="text-sm">Carregando comentários...</span>
                  </div>
                ) : (() => {
                  const items = Array.isArray(commentsQuery.data) ? [...commentsQuery.data] : [];
                  items.sort((a, b) => {
                    const dateA = a?.created_at ? new Date(String(a.created_at)).getTime() : 0;
                    const dateB = b?.created_at ? new Date(String(b.created_at)).getTime() : 0;
                    return dateB - dateA;
                  });

                  if (items.length > 0) {
                    return (
                      <div className="divide-y divide-muted/50">
                        {items.map((c: any) => (
                          <div key={String(c?.id ?? Math.random())} className="py-2">
                            {renderCommentItem(c)}
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return (
                    <div className="text-center py-12 px-4 rounded-3xl border-2 border-dashed border-muted">
                      <div className="mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-4">
                        <Star className="h-6 w-6 text-muted-foreground/40" />
                      </div>
                      <h4 className="text-base font-semibold text-muted-foreground">Ainda não há comentários</h4>
                      <p className="text-sm text-muted-foreground/60 mt-1 max-w-xs mx-auto text-balance">
                        Seja o primeiro a compartilhar sua opinião sobre esta atividade!
                      </p>
                    </div>
                  );
                })()}
              </div>
            </CardContent>
          </Card>
          )}
        </main>
      </div>

      {/* ── Fixed Bottom Action Bar for Mobile in normal lessons ── */}
      {!isQuiz(currentActivity) && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t border-border/80 px-3 py-2 flex items-center justify-between gap-2 md:hidden shadow-lg">
          <Button
            variant="outline"
            size="sm"
            className="h-9 px-2.5 text-xs font-semibold gap-1"
            onClick={navigatePrev}
            disabled={currentIndex <= 0}
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Anterior</span>
          </Button>

          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted/70 hover:bg-muted text-xs font-medium border border-border/50 text-foreground transition-colors max-w-[170px] truncate"
            title="Ver lista de aulas"
          >
            <Folder className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="truncate">
              Aula {currentIndex + 1} de {filteredActivities.length}
            </span>
            <ChevronUp className="h-3 w-3 text-muted-foreground shrink-0" />
          </button>

          {(() => {
            const a = currentActivity;
            const sid = String(getActivityId(a, a?._moduleIndex, a?._activityIndex));
            const isCompleted = completedIds.has(sid);
            const isLastLesson = currentIndex >= filteredActivities.length - 1;
            const showCertOnBottomBar =
              isLastLesson &&
              (isCompleted || !allowManualCompletion) &&
              showCertificateButton &&
              certificateAllowed &&
              Boolean(enrollmentId);

            if (showCertOnBottomBar) {
              return (
                <Button
                  size="sm"
                  disabled={generatingCert}
                  className="h-9 px-3 text-xs font-bold gap-1.5 shadow-sm bg-amber-500 hover:bg-amber-600 text-white"
                  onClick={handleRequestCertificate}
                >
                  {generatingCert ? (
                    <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>Gerando...</span></>
                  ) : (
                    <><Award className="h-3.5 w-3.5" /><span>Certificado</span></>
                  )}
                </Button>
              );
            }

            return (
              <Button
                size="sm"
                disabled={!allowManualCompletion && isLastLesson}
                className={`h-9 px-3 text-xs font-semibold gap-1 shadow-sm ${
                  !allowManualCompletion || isCompleted
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
                onClick={() => {
                  if (allowManualCompletion && !isCompleted) {
                    toggleCompleted(a, a?._moduleIndex, a?._activityIndex);
                  }
                  if (!isLastLesson) {
                    navigateNext();
                  }
                }}
              >
                {!allowManualCompletion ? (
                  <>
                    <span>Próxima</span>
                    <ChevronRight className="h-4 w-4" />
                  </>
                ) : isCompleted ? (
                  <>
                    <span>{isLastLesson ? 'Concluído' : 'Próxima'}</span>
                    <ChevronRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>{isLastLesson ? 'Concluir' : 'Concluir & Avançar'}</span>
                  </>
                )}
              </Button>
            );
          })()}
        </div>
      )}

      {/* ── Certificate Download Dialog ────────────────────── */}
      <Dialog open={showCertDialog} onOpenChange={setShowCertDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GraduationCap className="h-5 w-5 text-amber-600" />
              Certificado de Conclusão
            </DialogTitle>
            <DialogDescription>
              Seu certificado está pronto para ser baixado.
            </DialogDescription>
          </DialogHeader>

          <div className="my-4 flex flex-col items-center text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center">
              <Award className="h-8 w-8 text-amber-600" />
            </div>
            <div className="space-y-1">
              <p className="text-lg font-bold text-foreground">
                Parabéns, {(() => {
                  try {
                    const userData = JSON.parse(localStorage.getItem('user_data') || '{}');
                    return userData?.name || userData?.nome || 'Aluno';
                  } catch { return 'Aluno'; }
                })()}!
              </p>
              <p className="text-sm text-muted-foreground">
                Você concluiu com êxito o curso de
              </p>
              <p className="text-base font-semibold text-amber-700">
                {course?.titulo || course?.nome || 'Curso'}
              </p>
              <p className="text-xs text-muted-foreground">
                concluído em {new Date().toLocaleDateString('pt-BR')}
                {courseTotalLabel ? ` • ${courseTotalLabel}` : ''}
              </p>
            </div>
            <div className="w-full max-w-xs border-t border-border pt-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Para acessar seu certificado oficial, clique no botão abaixo. O documento será gerado em PDF com o modelo padrão da instituição.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowCertDialog(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDownloadCertificate}
              disabled={generatingCert}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              {generatingCert ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Gerando PDF...</>
              ) : (
                <><Award className="h-4 w-4 mr-2" />Baixar Certificado PDF</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
