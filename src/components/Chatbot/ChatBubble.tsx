import { cn } from '@/lib/utils'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  PanelLeft,
  PanelLeftClose,
  Plus,
  Save,
  Send,
  Sparkles,
  Lock,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import {
  useTokenBudget,
  getTokenWarningLevel,
  formatTokenCount,
  tokenBudgetQueryKey,
  shouldWarnBeforeSending,
} from '@/hooks/use-token-budget'
import { useChatReferences } from '@/hooks/use-chat-references'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAuth } from '@/context/AuthContext'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardHeader, CardTitle } from '../../components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../components/ui/tooltip'
import { useSidebar } from '../../components/ui/sidebar'
import { ConfirmDialog } from '../../components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel } from '../../components/ui/form'
import { Input } from '../../components/ui/input'
import { Checkbox } from '../../components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { Switch } from '../../components/ui/switch'
import { Textarea } from '../../components/ui/textarea'
import { useToast } from '../../hooks/use-toast'
import { SKU_PATTERN } from '../../lib/validators/product'
import { ChatChart } from './ChatChart'
import { parseMessageText } from './messageText'
import {
  addMessageToHistory,
  clearConversationHistory,
  confirmAssistantAction,
  createNewConversation,
  deleteConversation,
  deleteRemoteConversation,
  fetchSavedConversations,
  getConversationHistory,
  getCurrentConversationId,
  getSavedConversations,
  getUsageStats,
  isVisualizationSkipped,
  loadConversation,
  loadRemoteConversation,
  previewAssistantAction,
  saveConversation,
  sendChatMessage,
  setCurrentConversationIdLocal,
  submitFeedback,
  submitFeedbackWithCorrection,
  isChatFeatureLockedError,
  type ChatResponseMetadata,
  type CreateProductActionMetadata,
  type GenericAssistantActionMetadata,
  type AssistantActionFormField,
  type VisualizationResult,
} from '../../services/chatService'
import { motivoParaAviso } from '@/utils/apiError'

const isDevEnvironment = import.meta.env.DEV
const devLog = (...args: unknown[]) => {
  if (isDevEnvironment) {
    console.log(...args)
  }
}

// Global flag used to debounce cache toast notifications
declare global {
  interface Window {
    __cache_toast_shown?: boolean
  }
}

// Define types for chat messages
interface ChatMessage {
  id: string
  text: string
  isUser: boolean
  timestamp: Date
  cached?: boolean
  trainingDataId?: string
  feedbackGiven?: 'CORRECT' | 'INCORRECT' | null
  visualization?: VisualizationResult
  tokenUsage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
  metadata?: ChatResponseMetadata
}

interface CreateProductFormState {
  name: string
  price: string
  sku: string
  categoryId: string
  needsModifiers: boolean
  modifierGroupIds: string[]
}

type GenericActionFormState = Record<string, string | boolean>

interface PendingCreateProductConfirmation {
  actionId: string
  idempotencyKey: string
  confirmationSummary: string
  productName: string
}

interface ChatFeatureLockNotice {
  message: string
  trialExpired?: boolean
  suspended?: boolean
}

const generateIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
        const randomNibble = Math.floor(Math.random() * 16)
        const value = char === 'x' ? randomNibble : (randomNibble & 0x3) | 0x8
        return value.toString(16)
      })

const isGenericAssistantAction = (action: ChatResponseMetadata['action'] | undefined): action is GenericAssistantActionMetadata =>
  Boolean(action && action.type !== 'create_product')

// Helper function to convert conversation history to chat messages
function convertHistoryToMessages(history: any[], welcomeText: string): ChatMessage[] {
  const messages: ChatMessage[] = []

  devLog('🔄 Converting history to messages:', {
    historyLength: history.length,
    historyPreview: history.slice(0, 3),
  })

  // Add welcome message if no history exists
  if (history.length === 0) {
    const welcomeMessage = {
      id: 'welcome',
      text: welcomeText,
      isUser: false,
      timestamp: new Date(),
      feedbackGiven: null, // Initialize feedback state
    }
    messages.push(welcomeMessage)
    devLog('👋 No history found, adding welcome message')
  } else {
    // Add welcome message first, then history
    messages.push({
      id: 'welcome',
      text: welcomeText,
      isUser: false,
      timestamp: new Date(Date.now() - (history.length + 1) * 1000), // Make it older
      feedbackGiven: null, // Initialize feedback state
    })

    // Convert history entries to chat messages
    history.forEach((entry, index) => {
      if (entry && entry.content && entry.role) {
        messages.push({
          id: `history-${index}-${entry.role}`,
          text: entry.content,
          isUser: entry.role === 'user',
          timestamp: new Date(entry.timestamp),
          cached: false,
          trainingDataId: entry.trainingDataId, // Cargar el ID para el feedback
          feedbackGiven: null, // Initialize feedback state
        })
      }
    })

    devLog('✅ History converted, total messages:', messages.length)
  }

  return messages
}

const getCreateProductFormFromAction = (action: CreateProductActionMetadata): CreateProductFormState => {
  return {
    name: action.draft.name || '',
    price: typeof action.draft.price === 'number' ? String(action.draft.price) : '',
    sku: action.draft.sku || '',
    categoryId: action.draft.categoryId || '',
    needsModifiers: Boolean(action.draft.needsModifiers),
    modifierGroupIds: action.draft.modifierGroupIds || [],
  }
}

const getGenericActionFormDefaults = (fields?: AssistantActionFormField[]): GenericActionFormState => {
  return (fields || []).reduce<GenericActionFormState>((acc, field) => {
    if (field.type === 'boolean') {
      acc[field.name] = Boolean(field.value)
    } else {
      acc[field.name] = field.value === undefined || field.value === null ? '' : String(field.value)
    }
    return acc
  }, {})
}

// Chat interface component inside the same file to avoid TypeScript module errors
function ChatInterface({ onClose, initialMessage }: { onClose: () => void; initialMessage?: { id: number; text: string } | null }) {
  const { t, i18n } = useTranslation()
  const { t: tCommon } = useTranslation('common')
  const { slug } = useParams<{ slug: string }>()
  const { venueId, fullBasePath } = useCurrentVenue()
  const { user } = useAuth()
  const userId = user?.id ?? null
  const venueSlug = slug ?? null
  const [showSidebar, setShowSidebar] = useState(true)
  const [savedConversations, setSavedConversations] = useState(() => getSavedConversations(venueSlug, userId))
  const [currentConversationId, setCurrentConversationId] = useState(() => getCurrentConversationId(venueSlug, userId))
  const [isExpanded, setIsExpanded] = useState(true)
  const [showReferencesPanel, setShowReferencesPanel] = useState(true)

  // AI References
  const { references, removeReference, clearReferences, getContextPrompt, referenceCount } = useChatReferences()
  // Initialize messages with conversation history
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const history = getConversationHistory(venueSlug, userId)
      return convertHistoryToMessages(history, t('chat.welcome'))
    } catch (error) {
      console.warn('Error loading chat history:', error)
      return [
        {
          id: 'welcome',
          text: t('chat.welcome'),
          isUser: false,
          timestamp: new Date(),
          feedbackGiven: null, // Initialize feedback state
        },
      ]
    }
  })
  const [messagesEndRef, setMessagesEndRef] = useState<HTMLDivElement | null>(null)
  const [isClearing, setIsClearing] = useState(false) // Prevent multiple clear operations
  const [isCreatingNew, setIsCreatingNew] = useState(false) // Prevent multiple new conversation operations
  const [isSaving, setIsSaving] = useState(false) // Prevent multiple save operations
  const [lastSavedMessageCount, setLastSavedMessageCount] = useState(0) // Track last saved state
  const [includeVisualization, setIncludeVisualization] = useState(false) // Toggle for chart generation
  const [productActionForms, setProductActionForms] = useState<Record<string, CreateProductFormState>>({})
  const [genericActionForms, setGenericActionForms] = useState<Record<string, GenericActionFormState>>({})
  const [isCreateProductSubmitting, setIsCreateProductSubmitting] = useState(false)
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null)
  const actionIdempotencyKeysRef = useRef<Record<string, string>>({})
  const [showCreateProductConfirm, setShowCreateProductConfirm] = useState(false)
  const [pendingCreateProductConfirmation, setPendingCreateProductConfirmation] = useState<PendingCreateProductConfirmation | null>(null)

  // Estados para diálogos de confirmación
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [conversationToDelete, setConversationToDelete] = useState<string | null>(null)

  // Estados para feedback dialog
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false)
  const [feedbackMessage, setFeedbackMessage] = useState<ChatMessage | null>(null)

  // Estados para diálogo de cambios sin guardar
  const [showUnsavedChangesDialog, setShowUnsavedChangesDialog] = useState(false)
  const [pendingAction, setPendingAction] = useState<'new' | 'load' | null>(null)
  const [conversationToLoad, setConversationToLoad] = useState<string | null>(null)

  // Estado para diálogo de advertencia de tokens
  const [showTokenWarningDialog, setShowTokenWarningDialog] = useState(false)
  const [pendingMessage, setPendingMessage] = useState<string | null>(null)
  const [featureLockNotice, setFeatureLockNotice] = useState<ChatFeatureLockNotice | null>(null)
  const chatbotDialogOverlayClassName = 'z-[10010]'
  const chatbotDialogContentClassName = 'z-[10020]'

  const { toast } = useToast()
  const queryClient = useQueryClient()

  // Fetch real token budget status from API
  const { data: tokenBudget, isLoading: isTokenBudgetLoading } = useTokenBudget(venueId)

  // Memoize usage stats; function reads external store, not component state
  const usageStats = useMemo(() => getUsageStats(venueSlug, userId), [venueSlug, userId])

  // Token warning level for styling
  const tokenWarningLevel = useMemo(() => {
    return getTokenWarningLevel(tokenBudget)
  }, [tokenBudget])

  useEffect(() => {
    let isMounted = true

    fetchSavedConversations(venueSlug, userId)
      .then(conversations => {
        if (isMounted) {
          setSavedConversations(conversations)
        }
      })
      .catch(error => {
        devLog('Could not load remote chat conversations, using local cache:', error)
      })

    return () => {
      isMounted = false
    }
  }, [venueSlug, userId])

  // Check if there's something to save or clear
  const canSaveConversation = useMemo(() => {
    const hasUserMessages = messages.some(msg => msg.isUser)

    // If no user messages, can't save
    if (!hasUserMessages) return false

    // Count current messages (excluding welcome message)
    const currentMessageCount = messages.filter(msg => msg.id !== 'welcome').length

    // Can save if there are messages and either:
    // 1. It's a new conversation (no ID yet)
    // 2. There are new messages since last save
    return currentMessageCount > 0 && (!currentConversationId || currentMessageCount > lastSavedMessageCount)
  }, [messages, currentConversationId, lastSavedMessageCount])

  const canClearConversation = useMemo(() => {
    const hasUserMessages = messages.some(msg => msg.isUser)
    return hasUserMessages
  }, [messages])

  const form = useForm({
    defaultValues: {
      message: '',
    },
  })

  const feedbackForm = useForm({
    defaultValues: {
      problemDescription: '',
    },
  })

  // Use TanStack Query mutation for chat messages
  const chatMutation = useMutation({
    mutationFn: async ({
      message,
      withVisualization,
      referencesContext,
      conversationId,
    }: {
      message: string
      withVisualization: boolean
      referencesContext?: string
      conversationId?: string | null
    }) => {
      // Debug: verificar estado de autenticación antes de enviar
      devLog('Enviando mensaje al asistente:', message, {
        venueSlug,
        includeVisualization: withVisualization,
        hasReferences: !!referencesContext,
      })
      return await sendChatMessage(message, {
        venueSlug,
        userId,
        conversationId,
        includeVisualization: withVisualization,
        referencesContext,
      })
    },
    onError: (error: Error) => {
      console.error('Chat error:', error)

      if (isChatFeatureLockedError(error)) {
        setFeatureLockNotice({
          message: error.message,
          trialExpired: error.trialExpired,
          suspended: error.suspended,
        })
        return
      }

      // Debounce toast errors to prevent spam
      if (!window[`__chat_error_${error.message}`]) {
        window[`__chat_error_${error.message}`] = true
        toast({
          variant: 'destructive',
          title: t('chat.errors.assistantTitle'),
          description: motivoParaAviso(error, t('chat.errors.sendFailed')),
        })
        // Clear debounce after 2 seconds
        setTimeout(() => {
          delete window[`__chat_error_${error.message}`]
        }, 2000)
      }
    },
  })

  // Simple positive feedback mutation
  const positiveFeedbackMutation = useMutation({
    mutationFn: ({ trainingDataId, messageId: _messageId }: { trainingDataId: string; messageId: string }) =>
      submitFeedback(trainingDataId, 'CORRECT'),
    onSuccess: (_, variables) => {
      // Update the message to show feedback was given
      setMessages(prev => prev.map(msg => (msg.id === variables.messageId ? { ...msg, feedbackGiven: 'CORRECT' } : msg)))

      toast({
        title: t('chat.feedback.thanksTitle'),
        description: t('chat.feedback.thanksDesc'),
      })
    },
    onError: error => {
      console.error('❌ Error submitting positive feedback:', error)
      toast({
        title: tCommon('error'),
        description: t('chat.feedback.sendError'),
        variant: 'destructive',
      })
    },
  })

  // Detailed negative feedback mutation with correction
  const negativeFeedbackMutation = useMutation({
    mutationFn: ({
      trainingDataId,
      problemDescription,
      originalQuestion,
      messageId: _messageId,
    }: {
      trainingDataId: string
      problemDescription: string
      originalQuestion: string
      messageId: string
    }) => submitFeedbackWithCorrection(trainingDataId, problemDescription, originalQuestion, { venueSlug, userId }),
    onSuccess: (result, variables) => {
      // Mark original message as having negative feedback
      setMessages(prev => prev.map(msg => (msg.id === variables.messageId ? { ...msg, feedbackGiven: 'INCORRECT' } : msg)))

      // Add corrected response if we got one
      if (result.correctedResponse) {
        const correctedMessage: ChatMessage = {
          id: `corrected-${Date.now()}`,
          text: result.correctedResponse,
          isUser: false,
          timestamp: new Date(),
          cached: false,
          trainingDataId: result.trainingDataId,
          feedbackGiven: null,
        }

        setMessages(prev => [...prev, correctedMessage])
        addMessageToHistory('assistant', result.correctedResponse, venueSlug, result.trainingDataId, userId)
      }

      // Close dialog
      setShowFeedbackDialog(false)
      setFeedbackMessage(null)
      feedbackForm.reset()

      toast({
        title: t('chat.feedback.sentTitle'),
        description: result.correctedResponse ? t('chat.feedback.correctedDesc') : t('chat.feedback.recordedDesc'),
      })
    },
    onError: error => {
      console.error('❌ Error submitting negative feedback:', error)
      toast({
        title: tCommon('error'),
        description: t('chat.feedback.sendError'),
        variant: 'destructive',
      })
    },
  })

  // Use useCallback to memoize functions
  const scrollToBottom = useCallback(() => {
    messagesEndRef?.scrollIntoView({ behavior: 'smooth' })
  }, [messagesEndRef])

  const clearingRef = useRef(false)

  // === FUNCIONES DE GESTIÓN DE CONVERSACIONES ===

  const handleClearHistory = useCallback(() => {
    if (clearingRef.current) {
      devLog('🚫 Clear operation already in progress')
      return
    }

    // Mostrar diálogo de confirmación
    setShowClearConfirm(true)
  }, [])

  const confirmClearHistory = useCallback(() => {
    try {
      clearingRef.current = true
      setIsClearing(true)

      devLog('🗑️ Starting chat history clear operation')

      clearConversationHistory(venueSlug, userId)
      setCurrentConversationId(null)
      setLastSavedMessageCount(0) // Reset save tracking when clearing

      // Reset to welcome message only
      const welcomeMessage = {
        id: 'welcome',
        text: t('chat.welcome'),
        isUser: false,
        timestamp: new Date(),
        feedbackGiven: null, // Initialize feedback state
      }

      setMessages([welcomeMessage])
      setProductActionForms({})
      setGenericActionForms({})

      devLog('✅ Chat history cleared successfully')

      toast({
        title: t('chat.toast.historyCleared.title'),
        description: t('chat.toast.historyCleared.desc'),
      })
    } catch (error) {
      console.error('❌ Error clearing chat history:', error)
      toast({
        variant: 'destructive',
        title: tCommon('error'),
        description: t('chat.errors.clearFailed', { defaultValue: 'Unable to clear history. Please try again.' }),
      })
    } finally {
      // Use setTimeout to prevent immediate re-execution
      setTimeout(() => {
        clearingRef.current = false
        setIsClearing(false)
      }, 100)
    }
  }, [toast, t, venueSlug])

  const handleSaveConversation = useCallback(async () => {
    if (isSaving) return

    const currentHistory = getConversationHistory(venueSlug, userId)
    if (currentHistory.length <= 1) {
      toast({
        title: t('chat.toast.nothingToSave.title', { defaultValue: 'Nothing to save' }),
        description: t('chat.toast.nothingToSave.desc', { defaultValue: 'You need at least one conversation to save it.' }),
      })
      return
    }

    setIsSaving(true)

    try {
      devLog('💾 Intentando guardar conversación:', {
        currentConversationId,
        messageCount: messages.filter(msg => msg.id !== 'welcome').length,
        lastSavedCount: lastSavedMessageCount,
        isUpdate: !!currentConversationId,
        venueSlug,
      })

      const conversationId = await saveConversation(undefined, venueSlug, currentConversationId, userId)

      devLog('✅ Conversación guardada con ID:', conversationId)

      if (conversationId) {
        const wasUpdate = currentConversationId === conversationId
        setCurrentConversationId(conversationId)
        setSavedConversations(getSavedConversations(venueSlug, userId))

        // Update last saved message count to prevent re-saving the same content
        const currentMessageCount = messages.filter(msg => msg.id !== 'welcome').length
        setLastSavedMessageCount(currentMessageCount)

        devLog('📋 Estado actualizado:', {
          wasUpdate,
          newConversationId: conversationId,
          savedCount: currentMessageCount,
        })

        toast({
          title: wasUpdate ? t('chat.toast.conversationUpdated.title') : t('chat.toast.conversationSaved.title'),
          description: wasUpdate ? t('chat.toast.conversationUpdated.desc') : t('chat.toast.conversationSaved.desc'),
        })
      }
    } catch (error) {
      console.error('Error saving conversation:', error)
      toast({
        variant: 'destructive',
        title: tCommon('error'),
        description: t('chat.errors.saveFailed', { defaultValue: 'Could not save the conversation.' }),
      })
    } finally {
      // Add delay to prevent spam clicking
      setTimeout(() => {
        setIsSaving(false)
      }, 1000)
    }
  }, [toast, isSaving, messages, currentConversationId, lastSavedMessageCount, t, venueSlug])

  // Función que ejecuta la creación de nueva conversación
  const performCreateNewConversation = useCallback(() => {
    setIsCreatingNew(true)

    try {
      createNewConversation(venueSlug, userId)
      setCurrentConversationId(null)
      setCurrentConversationIdLocal(null, venueSlug, userId)
      setSavedConversations(getSavedConversations(venueSlug, userId))
      setLastSavedMessageCount(0)

      const welcomeMessage = {
        id: 'welcome',
        text: t('chat.welcome'),
        isUser: false,
        timestamp: new Date(),
        feedbackGiven: null,
      }
      setMessages([welcomeMessage])
      setProductActionForms({})
      setGenericActionForms({})

      toast({
        title: t('chat.toast.newConversation.title'),
        description: t('chat.toast.newConversation.desc'),
      })
    } catch (error) {
      console.error('Error creating new conversation:', error)
      toast({
        variant: 'destructive',
        title: tCommon('error'),
        description: t('chat.errors.createConversation'),
      })
    } finally {
      setTimeout(() => {
        setIsCreatingNew(false)
      }, 1000)
    }
  }, [toast, t, venueSlug, userId])

  const handleNewConversation = useCallback(() => {
    if (isCreatingNew) return

    const hasUserMessages = messages.some(msg => msg.isUser)

    if (!hasUserMessages) {
      toast({
        title: t('chat.toast.alreadyNew.title'),
        description: t('chat.toast.alreadyNew.desc'),
      })
      return
    }

    // Si hay cambios sin guardar, mostrar confirmación
    if (canSaveConversation) {
      setPendingAction('new')
      setShowUnsavedChangesDialog(true)
      return
    }

    performCreateNewConversation()
  }, [messages, isCreatingNew, canSaveConversation, t, toast, performCreateNewConversation])

  // Función que ejecuta la carga de conversación
  const performLoadConversation = useCallback(
    async (conversationId: string) => {
      const remoteConversation = await loadRemoteConversation(conversationId, venueSlug, userId).catch(error => {
        devLog('Could not load remote conversation, trying local cache:', error)
        return null
      })

      if (remoteConversation || loadConversation(conversationId, venueSlug, userId)) {
        const history = remoteConversation?.history || getConversationHistory(venueSlug, userId)
        const convertedMessages = convertHistoryToMessages(history, t('chat.welcome'))
        setMessages(convertedMessages)
        setProductActionForms({})
        setGenericActionForms({})
        setCurrentConversationId(conversationId)
        setCurrentConversationIdLocal(conversationId, venueSlug, userId)

        const currentMessageCount = convertedMessages.filter(msg => msg.id !== 'welcome').length
        setLastSavedMessageCount(currentMessageCount)

        const conversation = remoteConversation || savedConversations.find(conv => conv.id === conversationId)
        toast({
          title: t('chat.toast.conversationLoaded.title'),
          description: t('chat.toast.conversationLoaded.desc', { title: conversation?.title }),
        })
      }
    },
    [savedConversations, toast, t, venueSlug, userId],
  )

  const handleLoadConversation = useCallback(
    (conversationId: string) => {
      // Si hay cambios sin guardar y es una conversación diferente, mostrar confirmación
      if (canSaveConversation && conversationId !== currentConversationId) {
        setPendingAction('load')
        setConversationToLoad(conversationId)
        setShowUnsavedChangesDialog(true)
        return
      }

      performLoadConversation(conversationId)
    },
    [canSaveConversation, currentConversationId, performLoadConversation],
  )

  const handleDeleteConversation = useCallback((conversationId: string) => {
    setConversationToDelete(conversationId)
    setShowDeleteConfirm(true)
  }, [])

  const confirmDeleteConversation = useCallback(async () => {
    if (!conversationToDelete) return

    const conversation = savedConversations.find(conv => conv.id === conversationToDelete)

    await deleteRemoteConversation(conversationToDelete).catch(error => {
      devLog('Could not delete remote conversation, deleting local cache only:', error)
    })

    if (deleteConversation(conversationToDelete, venueSlug, userId)) {
      setSavedConversations(getSavedConversations(venueSlug, userId))

      // Si es la conversación actual, resetear
      if (conversationToDelete === currentConversationId) {
        const welcomeMessage = {
          id: 'welcome',
          text: t('chat.welcome'),
          isUser: false,
          timestamp: new Date(),
          feedbackGiven: null, // Initialize feedback state
        }
        setMessages([welcomeMessage])
        setProductActionForms({})
        setGenericActionForms({})
        setCurrentConversationId(null)
        setCurrentConversationIdLocal(null, venueSlug, userId)
      }

      toast({
        title: t('chat.toast.conversationDeleted.title'),
        description: t('chat.toast.conversationDeleted.desc', { title: conversation?.title }),
      })
    }

    setConversationToDelete(null)
  }, [conversationToDelete, savedConversations, currentConversationId, toast, t, venueSlug, userId])

  // Handle feedback dialog submission
  const handleFeedbackSubmit = useCallback(
    (values: { problemDescription: string }) => {
      if (!feedbackMessage?.trainingDataId) return

      // Find the user question that corresponds to this AI message
      const messageIndex = messages.findIndex(msg => msg.id === feedbackMessage.id)
      const userMessage = messageIndex > 0 ? messages[messageIndex - 1] : null
      const originalQuestion = userMessage?.isUser ? userMessage.text : t('chat.feedback.previousQuestion')

      negativeFeedbackMutation.mutate({
        trainingDataId: feedbackMessage.trainingDataId,
        problemDescription: values.problemDescription,
        originalQuestion,
        messageId: feedbackMessage.id,
      })
    },
    [feedbackMessage, messages, negativeFeedbackMutation, t],
  )

  // Handlers para el diálogo de cambios sin guardar
  const handleSaveAndProceed = useCallback(async () => {
    await handleSaveConversation()
    setShowUnsavedChangesDialog(false)

    if (pendingAction === 'new') {
      performCreateNewConversation()
    } else if (pendingAction === 'load' && conversationToLoad) {
      performLoadConversation(conversationToLoad)
    }

    setPendingAction(null)
    setConversationToLoad(null)
  }, [handleSaveConversation, pendingAction, conversationToLoad, performCreateNewConversation, performLoadConversation])

  const handleDiscardAndProceed = useCallback(() => {
    setShowUnsavedChangesDialog(false)

    if (pendingAction === 'new') {
      performCreateNewConversation()
    } else if (pendingAction === 'load' && conversationToLoad) {
      performLoadConversation(conversationToLoad)
    }

    setPendingAction(null)
    setConversationToLoad(null)
  }, [pendingAction, conversationToLoad, performCreateNewConversation, performLoadConversation])

  const handleCancelUnsavedChanges = useCallback(() => {
    setShowUnsavedChangesDialog(false)
    setPendingAction(null)
    setConversationToLoad(null)
  }, [])

  // Scroll to bottom when new messages are added
  useEffect(() => {
    scrollToBottom()
  }, [messages, scrollToBottom])

  // Add debug logging and sync check
  useEffect(() => {
    const history = getConversationHistory(venueSlug, userId)

    devLog('📚 Chat history status:', {
      venueSlug,
      historyLength: history.length,
      messagesLength: messages.length,
      lastHistoryEntry: history[history.length - 1],
      lastMessage: messages[messages.length - 1],
    })

    if (history.length > 0) {
      devLog('💾 Current localStorage history:', history)
    }
  }, [messages, venueSlug])

  // Check token warning and show dialog if needed
  const tokenWarning = useMemo(() => shouldWarnBeforeSending(tokenBudget), [tokenBudget])
  // Use fullBasePath so billing link works in both /venues/:slug and
  // /wl/venues/:slug routes (white-label). Fall back to / when there's no
  // venue slug (chatbot shouldn't render anyway in that case).
  const billingPath = venueSlug ? `${fullBasePath}/settings/billing` : '/'

  // Function to actually send the message (used by both direct send and action forms)
  const sendMessage = useCallback(
    (message: string, options?: { backendMessage?: string; visibleMessage?: string }) => {
      const visibleMessage = options?.visibleMessage ?? message
      const backendMessage = options?.backendMessage ?? message

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        text: visibleMessage,
        isUser: true,
        timestamp: new Date(),
        feedbackGiven: null, // Initialize feedback state
      }

      // Add user message to UI and localStorage immediately
      setMessages(prev => [...prev, userMessage])
      addMessageToHistory('user', visibleMessage, venueSlug, undefined, userId)

      // Get references context if there are any references
      const referencesContext = referenceCount > 0 ? getContextPrompt() : undefined

      // Use TanStack Query mutation to send the message
      chatMutation.mutate(
        { message: backendMessage, withVisualization: includeVisualization, referencesContext, conversationId: currentConversationId },
        {
          onSuccess: result => {
            setFeatureLockNotice(null)
            if (result.conversationId && result.conversationId !== currentConversationId) {
              setCurrentConversationId(result.conversationId)
              setCurrentConversationIdLocal(result.conversationId, venueSlug, userId)
            }
            const botMessage: ChatMessage = {
              id: `bot-${Date.now()}`,
              text: result.response,
              isUser: false,
              timestamp: new Date(),
              cached: result.cached,
              trainingDataId: result.trainingDataId,
              feedbackGiven: null, // Initialize feedback state
              visualization: result.visualization,
              tokenUsage: result.tokenUsage,
              metadata: result.metadata,
            }

            // Debug: Log trainingDataId to console
            devLog('🔍 Bot message trainingDataId:', result.trainingDataId)

            // Add bot message to UI and localStorage
            setMessages(prev => [...prev, botMessage])
            addMessageToHistory('assistant', result.response, venueSlug, result.trainingDataId, userId)
            fetchSavedConversations(venueSlug, userId)
              .then(setSavedConversations)
              .catch(error => devLog('Could not refresh remote conversations:', error))

            const action = result.metadata?.action
            if (action?.type === 'create_product' && action.stage === 'collect') {
              setProductActionForms(prev => ({
                ...prev,
                [botMessage.id]: getCreateProductFormFromAction(action),
              }))
            }

            if (isGenericAssistantAction(action) && action.type === 'requires_input' && action.formFields?.length) {
              setGenericActionForms(prev => ({
                ...prev,
                [botMessage.id]: getGenericActionFormDefaults(action.formFields),
              }))
            }

            // Show cache indicator if response was cached (debounced)
            if (result.cached && !window.__cache_toast_shown) {
              window.__cache_toast_shown = true
              toast({
                title: 'Respuesta desde cache',
                description: 'Esta respuesta se obtuvo del cache local para ahorrar recursos.',
              })
              // Reset cache toast after 5 seconds
              setTimeout(() => {
                delete window.__cache_toast_shown
              }, 5000)
            }

            // Invalidate token budget to refresh the count after usage
            queryClient.invalidateQueries({ queryKey: tokenBudgetQueryKey })

            devLog('✅ Message exchange completed and saved to history')
          },
        },
      )
    },
    [chatMutation, includeVisualization, queryClient, toast, venueSlug, userId, referenceCount, getContextPrompt, currentConversationId],
  )

  // Initial message handling for messages dispatched from outside the panel
  // (e.g. the Home page chatbot input → `chatbot:openWithMessage` event).
  //
  // Why a ref + microtask defer instead of a plain `useEffect(() => sendMessage(...))`:
  //   1. `sendMessage` depends on `chatMutation`, which TanStack Query
  //      re-creates on every render. If we put `sendMessage` in deps, the
  //      effect re-fires constantly. Using a ref keeps the latest function
  //      reference without spurious re-runs.
  //   2. We must fire AFTER the component is fully committed so the
  //      mutation's `onSuccess` callback isn't lost to a render/cleanup
  //      race. A `setTimeout(..., 0)` defers the dispatch to the next
  //      macrotask, after React has painted the panel.
  const sendMessageRef = useRef(sendMessage)
  useEffect(() => {
    sendMessageRef.current = sendMessage
  }, [sendMessage])

  const lastDispatchedInitialIdRef = useRef<number | null>(null)
  useEffect(() => {
    if (!initialMessage) return
    if (lastDispatchedInitialIdRef.current === initialMessage.id) return
    const trimmed = initialMessage.text.trim()
    if (!trimmed) return
    // Snapshot the id locally — only commit it to the ref *after* the timer
    // has fired the dispatch. That way StrictMode's mount→cleanup→mount
    // double-invoke can't leave the ref marked as "dispatched" while having
    // canceled the only scheduled dispatch (which is what made the message
    // never fire).
    const idForThisRun = initialMessage.id
    const timer = setTimeout(() => {
      lastDispatchedInitialIdRef.current = idForThisRun
      sendMessageRef.current(trimmed)
    }, 0)
    return () => clearTimeout(timer)
  }, [initialMessage])

  // Handle confirmation to send despite token warning
  const handleConfirmSendWithWarning = useCallback(() => {
    if (pendingMessage) {
      sendMessage(pendingMessage)
      setPendingMessage(null)
    }
    setShowTokenWarningDialog(false)
  }, [pendingMessage, sendMessage])

  const onSubmit = async (values: { message: string }) => {
    if (!values.message.trim()) return

    // Check if we should warn the user about token usage
    if (tokenWarning.shouldWarn && (tokenWarning.warningType === 'exhausted' || tokenWarning.warningType === 'overage')) {
      setPendingMessage(values.message)
      setShowTokenWarningDialog(true)
      return
    }

    form.reset()
    sendMessage(values.message)
  }

  const updateGenericActionForm = useCallback((messageId: string, fieldName: string, value: string | boolean) => {
    setGenericActionForms(prev => ({
      ...prev,
      [messageId]: {
        ...(prev[messageId] || {}),
        [fieldName]: value,
      },
    }))
  }, [])

  const submitGenericActionFields = useCallback(
    (messageId: string, action: GenericAssistantActionMetadata) => {
      const fields = action.formFields || []
      const formState = genericActionForms[messageId] || getGenericActionFormDefaults(fields)
      const missingRequired = fields.filter(field => {
        if (!field.required) return false
        const value = formState[field.name]
        if (field.type === 'boolean') return value !== true && value !== false
        return typeof value !== 'string' || value.trim().length === 0
      })

      if (missingRequired.length > 0) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: `Faltan campos obligatorios: ${missingRequired.map(field => field.label).join(', ')}`,
        })
        return
      }

      const fieldLines = fields
        .map(field => {
          const value = formState[field.name]
          if (value === undefined || value === null || value === '') {
            return null
          }
          return `${field.name}: ${String(value)}`
        })
        .filter(Boolean)

      if (fieldLines.length === 0) {
        return
      }

      const visibleSummary = fields
        .map(field => {
          const value = formState[field.name]
          if (value === undefined || value === null || value === '') {
            return null
          }
          return `${field.label}: ${String(value)}`
        })
        .filter(Boolean)
        .join(', ')

      sendMessage(visibleSummary || 'Completé los campos solicitados.', {
        backendMessage: fieldLines.join('\n'),
        visibleMessage: visibleSummary || 'Completé los campos solicitados.',
      })
    },
    [genericActionForms, sendMessage, tCommon, toast],
  )

  const updateProductActionForm = useCallback((messageId: string, updates: Partial<CreateProductFormState>) => {
    setProductActionForms(prev => ({
      ...prev,
      [messageId]: {
        ...(prev[messageId] || {
          name: '',
          price: '',
          sku: '',
          categoryId: '',
          needsModifiers: false,
          modifierGroupIds: [],
        }),
        ...updates,
      },
    }))
  }, [])

  const handleToggleModifierGroup = useCallback((messageId: string, groupId: string, checked: boolean) => {
    setProductActionForms(prev => {
      const current = prev[messageId] || {
        name: '',
        price: '',
        sku: '',
        categoryId: '',
        needsModifiers: false,
        modifierGroupIds: [],
      }
      const nextModifierGroupIds = checked
        ? Array.from(new Set([...(current.modifierGroupIds || []), groupId]))
        : (current.modifierGroupIds || []).filter(id => id !== groupId)

      return {
        ...prev,
        [messageId]: {
          ...current,
          modifierGroupIds: nextModifierGroupIds,
        },
      }
    })
  }, [])

  const submitCreateProductAction = useCallback(
    async (messageId: string, action: CreateProductActionMetadata) => {
      const formState = productActionForms[messageId] || getCreateProductFormFromAction(action)
      const parsedPrice = Number(formState.price.replace(',', '.'))

      if (!formState.name.trim()) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: t('chat.createProduct.validation.nameRequired'),
        })
        return
      }

      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: t('chat.createProduct.validation.priceRequired'),
        })
        return
      }

      if (!formState.sku.trim() || !SKU_PATTERN.test(formState.sku.trim())) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: t('chat.createProduct.validation.skuInvalid'),
        })
        return
      }

      if (!formState.categoryId) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: t('chat.createProduct.validation.categoryRequired'),
        })
        return
      }

      if (formState.needsModifiers && action.modifierGroups.length > 0 && formState.modifierGroupIds.length === 0) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: t('chat.createProduct.validation.modifierGroupRequired'),
        })
        return
      }

      const draftPayload = {
        name: formState.name.trim(),
        price: Number(parsedPrice.toFixed(2)),
        sku: formState.sku.trim().toUpperCase(),
        categoryId: formState.categoryId,
        type: action.draft.type,
        needsModifiers: formState.needsModifiers,
        modifierGroupIds: formState.needsModifiers ? formState.modifierGroupIds : [],
      }

      const formatMissingField = (field: string): string => {
        const labels: Record<string, string> = {
          name: t('chat.createProduct.fields.name'),
          price: t('chat.createProduct.fields.price'),
          sku: t('chat.createProduct.fields.sku'),
          categoryId: t('chat.createProduct.fields.category'),
        }
        return labels[field] || field
      }

      const idempotencyKey = generateIdempotencyKey()

      setIsCreateProductSubmitting(true)
      try {
        const preview = await previewAssistantAction(
          {
            actionType: 'create_product',
            draft: draftPayload,
            conversationId: currentConversationId || undefined,
          },
          { venueSlug, userId },
        )

        updateProductActionForm(messageId, {
          name: preview.normalizedDraft.name || '',
          price: typeof preview.normalizedDraft.price === 'number' ? String(preview.normalizedDraft.price) : '',
          sku: preview.normalizedDraft.sku || '',
          categoryId: preview.normalizedDraft.categoryId || '',
          needsModifiers: Boolean(preview.normalizedDraft.needsModifiers),
          modifierGroupIds: preview.normalizedDraft.modifierGroupIds || [],
        })

        if (!preview.canConfirm || preview.missingFields.length > 0) {
          toast({
            variant: 'destructive',
            title: tCommon('error'),
            description: `Faltan campos obligatorios: ${preview.missingFields.map(formatMissingField).join(', ')}`,
          })
          return
        }

        setPendingCreateProductConfirmation({
          actionId: preview.actionId,
          idempotencyKey,
          confirmationSummary: preview.confirmationSummary,
          productName: preview.normalizedDraft.name || draftPayload.name,
        })
        setShowCreateProductConfirm(true)
      } catch (error) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: error instanceof Error ? error.message : 'No se pudo completar la acción',
        })
      } finally {
        setIsCreateProductSubmitting(false)
      }
    },
    [
      currentConversationId,
      productActionForms,
      t,
      tCommon,
      toast,
      updateProductActionForm,
      userId,
      venueSlug,
      setPendingCreateProductConfirmation,
      setShowCreateProductConfirm,
    ],
  )

  const confirmCreateProductAction = useCallback(async () => {
    if (!pendingCreateProductConfirmation) {
      return
    }

    setShowCreateProductConfirm(false)
    setIsCreateProductSubmitting(true)

    try {
      const userConfirmationText = `Confirmo crear el producto "${pendingCreateProductConfirmation.productName}".`
      const confirmationMessage: ChatMessage = {
        id: `user-confirm-${Date.now()}`,
        text: userConfirmationText,
        isUser: true,
        timestamp: new Date(),
        feedbackGiven: null,
      }

      setMessages(prev => [...prev, confirmationMessage])
      addMessageToHistory('user', userConfirmationText, venueSlug, undefined, userId)

      const confirmResult = await confirmAssistantAction(
        pendingCreateProductConfirmation.actionId,
        pendingCreateProductConfirmation.idempotencyKey,
      )

      const botMessage: ChatMessage = {
        id: `bot-${Date.now()}`,
        text: confirmResult.response,
        isUser: false,
        timestamp: new Date(),
        feedbackGiven: null,
        metadata: confirmResult.metadata,
        trainingDataId: confirmResult.auditId,
      }

      setMessages(prev => [...prev, botMessage])
      addMessageToHistory('assistant', confirmResult.response, venueSlug, confirmResult.auditId, userId)

      if (confirmResult.status === 'confirmed') {
        toast({
          title: t('chat.createProduct.createdTitle'),
          description: confirmResult.response,
        })
      } else if (confirmResult.status === 'requires_input') {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: confirmResult.response,
        })
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: tCommon('error'),
        description: error instanceof Error ? error.message : 'No se pudo confirmar la acción',
      })
    } finally {
      setPendingCreateProductConfirmation(null)
      setIsCreateProductSubmitting(false)
    }
  }, [pendingCreateProductConfirmation, t, tCommon, toast, userId, venueSlug])

  const confirmGenericAssistantAction = useCallback(
    async (action: GenericAssistantActionMetadata, doubleConfirmed = false) => {
      if (!action.actionId) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: 'No se pudo confirmar la acción: falta el identificador de la vista previa.',
        })
        return
      }

      const actionId = action.actionId
      const idempotencyKey = actionIdempotencyKeysRef.current[actionId] ?? generateIdempotencyKey()
      actionIdempotencyKeysRef.current[actionId] = idempotencyKey
      setConfirmingActionId(actionId)

      const userConfirmationText = doubleConfirmed ? 'Confirmo definitivamente esta acción.' : 'Confirmo esta acción.'

      try {
        const confirmationMessage: ChatMessage = {
          id: `user-confirm-${Date.now()}`,
          text: userConfirmationText,
          isUser: true,
          timestamp: new Date(),
          feedbackGiven: null,
        }

        setMessages(prev => [...prev, confirmationMessage])
        addMessageToHistory('user', userConfirmationText, venueSlug, undefined, userId)

        const confirmResult = await confirmAssistantAction(actionId, idempotencyKey, doubleConfirmed)
        const resultAction: GenericAssistantActionMetadata = {
          type: confirmResult.status as GenericAssistantActionMetadata['type'],
          actionId,
          entityId: confirmResult.entityId,
        }

        const botMessage: ChatMessage = {
          id: `bot-${Date.now()}`,
          text: confirmResult.response,
          isUser: false,
          timestamp: new Date(),
          feedbackGiven: null,
          metadata: {
            ...confirmResult.metadata,
            action: confirmResult.metadata?.action ?? resultAction,
          },
          trainingDataId: confirmResult.auditId,
        }

        setMessages(prev => [...prev, botMessage])
        addMessageToHistory('assistant', confirmResult.response, venueSlug, confirmResult.auditId, userId)

        if (confirmResult.status === 'confirmed') {
          delete actionIdempotencyKeysRef.current[actionId]
          toast({
            title: 'Acción ejecutada',
            description: confirmResult.response,
          })
        } else if (confirmResult.status === 'double_confirm') {
          toast({
            title: 'Confirmación adicional requerida',
            description: confirmResult.response,
          })
        } else if (confirmResult.status === 'expired' || confirmResult.status === 'error' || confirmResult.status === 'permission_denied') {
          delete actionIdempotencyKeysRef.current[actionId]
          toast({
            variant: 'destructive',
            title: tCommon('error'),
            description: confirmResult.response,
          })
        }
      } catch (error) {
        toast({
          variant: 'destructive',
          title: tCommon('error'),
          description: error instanceof Error ? error.message : 'No se pudo confirmar la acción',
        })
      } finally {
        setConfirmingActionId(null)
      }
    },
    [tCommon, toast, userId, venueSlug],
  )

  // Calcular ancho basado en estado
  const cardWidth = useMemo(() => {
    if (!isExpanded) return 'w-80 sm:w-96'
    if (showSidebar) return 'w-[900px] sm:w-[1000px]'
    return 'w-[700px] sm:w-[800px]'
  }, [isExpanded, showSidebar])

  return (
    <Card className={`${cardWidth} ${isExpanded ? 'h-[700px]' : 'h-auto'} bg-popover overflow-hidden rounded-2xl border-0 flex flex-col`}>
      <CardHeader className="py-2.5 px-4 flex flex-row items-center justify-between space-y-0 bg-popover border-b border-border/40 shrink-0">
        <div className="flex items-center gap-2">
          {/* Toggle Sidebar - only show when expanded */}
          {isExpanded && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => setShowSidebar(!showSidebar)}
              aria-label={showSidebar ? t('chat.sidebar.hide') : t('chat.sidebar.show')}
              title={showSidebar ? t('chat.sidebar.hide') : t('chat.sidebar.show')}
            >
              {showSidebar ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeft className="h-4 w-4" />}
            </Button>
          )}
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            {t('chat.title')}
            {canSaveConversation && (
              <Badge variant="outline" className="text-xs font-normal flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-yellow-500 rounded-full" />
                {t('chat.status.unsaved')}
              </Badge>
            )}
            {!canSaveConversation && currentConversationId && (
              <Badge variant="secondary" className="text-xs font-normal">
                {t('chat.status.saved')}
              </Badge>
            )}
            {/* Token Budget Indicator */}
            {isTokenBudgetLoading ? (
              <span className="text-xs text-muted-foreground font-normal flex items-center gap-1">
                <Loader2 className="h-3 w-3 animate-spin" />
              </span>
            ) : tokenBudget ? (
              <Badge
                variant={tokenWarningLevel === 'normal' ? 'secondary' : 'outline'}
                className={`text-xs font-normal flex items-center gap-1 ${
                  tokenWarningLevel === 'overage'
                    ? 'border-red-500 text-red-600 dark:text-red-400'
                    : tokenWarningLevel === 'danger'
                      ? 'border-orange-500 text-orange-600 dark:text-orange-400'
                      : tokenWarningLevel === 'warning'
                        ? 'border-yellow-500 text-yellow-600 dark:text-yellow-400'
                        : ''
                }`}
                title={tokenBudget.warning || t('chat.tokens.available')}
              >
                {tokenWarningLevel === 'overage' ? <AlertTriangle className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                {formatTokenCount(tokenBudget.totalAvailable)} {t('chat.tokens.remaining')}
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground font-normal">
                ({usageStats.remainingRequests} {t('chat.queriesRemaining')})
              </span>
            )}
          </CardTitle>
        </div>
        <div className="flex items-center space-x-1">
          {/* Save */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={handleSaveConversation}
            disabled={!canSaveConversation || isSaving}
            aria-label={t('chat.actions.save_conversation')}
            title={canSaveConversation ? t('chat.actions.save_conversation') : t('chat.actions.already_saved')}
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          </Button>

          {/* New */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={handleNewConversation}
            disabled={isCreatingNew}
            aria-label={t('chat.actions.new_conversation')}
            title={t('chat.actions.new_conversation')}
          >
            {isCreatingNew ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          </Button>

          {/* Dropdown Menu */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t('chat.menu.options')}>
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={5} className="z-10000">
              <DropdownMenuItem onClick={() => setIsExpanded(!isExpanded)}>
                {isExpanded ? (
                  <>
                    <Minimize2 className="h-4 w-4 mr-2" />
                    {t('chat.menu.collapse')}
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-4 w-4 mr-2" />
                    {t('chat.menu.expand')}
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleClearHistory}
                disabled={isClearing || !canClearConversation}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t('chat.menu.clearHistory')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Close */}
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label={t('chat.actions.close_chat')}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>

      {/* Main content area with sidebar */}
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        {showSidebar && isExpanded && (
          <aside className="w-[220px] border-r border-border bg-muted/30 flex flex-col shrink-0">
            {/* New conversation button */}
            <div className="p-3 border-b border-border">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start gap-2"
                onClick={handleNewConversation}
                disabled={isCreatingNew}
              >
                {isCreatingNew ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {t('chat.sidebar.newChat')}
              </Button>
            </div>

            {/* Conversations list */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {savedConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center px-2">
                  <History className="h-8 w-8 text-muted-foreground/30 mb-2" />
                  <p className="text-xs text-muted-foreground">{t('chat.saved.emptyTitle')}</p>
                </div>
              ) : (
                savedConversations.map(conversation => (
                  <div
                    key={conversation.id}
                    className={`p-2 rounded-md cursor-pointer transition-colors group ${
                      conversation.id === currentConversationId ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
                    }`}
                    onClick={() => handleLoadConversation(conversation.id)}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{conversation.title}</p>
                        <p className="text-xs text-muted-foreground truncate">{conversation.lastMessage}</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive shrink-0"
                        onClick={e => {
                          e.stopPropagation()
                          handleDeleteConversation(conversation.id)
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* Chat area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* References Panel */}
          {referenceCount > 0 && (
            <div className="border-b border-border bg-muted/30 shrink-0">
              <button
                onClick={() => setShowReferencesPanel(!showReferencesPanel)}
                className="w-full flex items-center justify-between px-4 py-2 text-sm font-medium text-foreground hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <span>
                    {t('chat.references.panelTitle', { defaultValue: 'Referencias AI' })} ({referenceCount})
                  </span>
                </div>
                {showReferencesPanel ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              {showReferencesPanel && (
                <div className="px-4 pb-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {references.map(ref => (
                      <Badge
                        key={ref.id}
                        variant="secondary"
                        className="flex items-center gap-1.5 pl-2.5 pr-1 py-1 text-xs cursor-pointer hover:bg-destructive/10 transition-colors group"
                        onClick={() => removeReference(ref.id)}
                      >
                        <span>{ref.label}</span>
                        <X className="h-3 w-3 text-muted-foreground group-hover:text-destructive transition-colors" />
                      </Badge>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearReferences}
                      className="text-xs text-muted-foreground hover:text-destructive h-7"
                    >
                      <Trash2 className="h-3 w-3 mr-1" />
                      {t('chat.references.clearAll', { defaultValue: 'Limpiar todas' })}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Messages */}
          <div className={`flex-1 p-4 overflow-y-auto bg-background ${!isExpanded ? 'h-72' : ''}`}>
            <div className="space-y-4">
              {featureLockNotice ? (
                <div className="max-w-xl mx-auto mt-6">
                  <div className="rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/20 p-4">
                    <div className="flex items-start gap-3">
                      <div className="rounded-full bg-amber-100 dark:bg-amber-900/40 p-2">
                        <Lock className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                      </div>
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                          {featureLockNotice.suspended
                            ? 'Tu suscripción del asistente está suspendida'
                            : featureLockNotice.trialExpired
                              ? 'Tu prueba del asistente expiró'
                              : 'Activa el feature CHATBOT para usar el asistente'}
                        </p>
                        <p className="text-xs text-amber-800/90 dark:text-amber-300/90">{featureLockNotice.message}</p>
                        <Button asChild size="sm" className="mt-1">
                          <Link to={billingPath}>
                            Activar ahora
                            <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((message, index) => (
                  <div key={message.id} className={`flex ${message.isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] px-3 py-2 rounded-lg theme-transition ${
                        message.isUser ? 'bg-primary text-primary-foreground' : 'bg-card text-card-foreground border border-border'
                      }`}
                    >
                      <p className="text-sm whitespace-pre-wrap">{parseMessageText(message.text, message.isUser)}</p>
                      <div className="flex items-center justify-between mt-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs opacity-70">
                            {message.timestamp.toLocaleTimeString(getIntlLocale(i18n.language), {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                          {message.tokenUsage && message.tokenUsage.totalTokens > 0 && (
                            <TooltipProvider delayDuration={0}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="text-xs opacity-50 cursor-help flex items-center gap-0.5">
                                    <Zap className="w-3 h-3" />
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="text-xs">
                                  {message.tokenUsage.totalTokens.toLocaleString()} tokens
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                        {message.cached && (
                          <span className="text-xs px-1 rounded border bg-green-50 dark:bg-green-950/50 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200">
                            {t('chat.labels.cache')}
                          </span>
                        )}
                      </div>
                      {!message.isUser && index > 0 && (
                        <div className="flex items-center space-x-2 mt-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            className={`h-6 w-6 p-0 ${
                              message.feedbackGiven === 'CORRECT'
                                ? 'bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-300 hover:bg-green-100 dark:hover:bg-green-900/50'
                                : ''
                            }`}
                            aria-label={t('chat.a11y.positiveFeedback')}
                            onClick={() => {
                              devLog('👍 Thumbs up clicked, trainingDataId:', message.trainingDataId)
                              if (message.trainingDataId) {
                                positiveFeedbackMutation.mutate({
                                  trainingDataId: message.trainingDataId,
                                  messageId: message.id,
                                })
                              } else {
                                devLog('❌ No trainingDataId found for message:', message)
                                toast({
                                  title: t('chat.feedback.unavailableTitle'),
                                  description: t('chat.feedback.unavailableDesc'),
                                  variant: 'destructive',
                                })
                              }
                            }}
                            disabled={positiveFeedbackMutation.isPending}
                          >
                            <ThumbsUp className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className={`h-6 w-6 p-0 ${
                              message.feedbackGiven === 'INCORRECT'
                                ? 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50'
                                : ''
                            }`}
                            aria-label={t('chat.a11y.negativeFeedback')}
                            onClick={() => {
                              devLog('👎 Thumbs down clicked, trainingDataId:', message.trainingDataId)
                              if (message.trainingDataId) {
                                setFeedbackMessage(message)
                                setShowFeedbackDialog(true)
                              } else {
                                devLog('❌ No trainingDataId found for message:', message)
                                toast({
                                  title: t('chat.feedback.unavailableTitle'),
                                  description: t('chat.feedback.unavailableDesc'),
                                  variant: 'destructive',
                                })
                              }
                            }}
                            disabled={negativeFeedbackMutation.isPending}
                          >
                            <ThumbsDown className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {!message.isUser &&
                        message.metadata?.action?.type === 'create_product' &&
                        message.metadata.action.stage === 'collect' && (
                          <div className="mt-3 p-3 rounded-md border border-border bg-muted/30 space-y-3">
                            <p className="text-xs font-medium">{t('chat.createProduct.formTitle')}</p>

                            <div className="space-y-2">
                              <label className="text-xs">{t('chat.createProduct.fields.name')}</label>
                              <Input
                                value={(productActionForms[message.id] || getCreateProductFormFromAction(message.metadata.action)).name}
                                onChange={e => updateProductActionForm(message.id, { name: e.target.value })}
                                disabled={chatMutation.isPending || isCreateProductSubmitting}
                                className="h-8 text-xs"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div className="space-y-2">
                                <label className="text-xs">{t('chat.createProduct.fields.price')}</label>
                                <Input
                                  value={(productActionForms[message.id] || getCreateProductFormFromAction(message.metadata.action)).price}
                                  onChange={e => updateProductActionForm(message.id, { price: e.target.value })}
                                  disabled={chatMutation.isPending || isCreateProductSubmitting}
                                  className="h-8 text-xs"
                                  inputMode="decimal"
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="text-xs">{t('chat.createProduct.fields.sku')}</label>
                                <Input
                                  value={(productActionForms[message.id] || getCreateProductFormFromAction(message.metadata.action)).sku}
                                  onChange={e => updateProductActionForm(message.id, { sku: e.target.value.toUpperCase() })}
                                  disabled={chatMutation.isPending || isCreateProductSubmitting}
                                  className="h-8 text-xs uppercase"
                                />
                              </div>
                            </div>

                            <div className="space-y-2">
                              <label className="text-xs">{t('chat.createProduct.fields.category')}</label>
                              <Select
                                value={
                                  (productActionForms[message.id] || getCreateProductFormFromAction(message.metadata.action)).categoryId
                                }
                                onValueChange={value => updateProductActionForm(message.id, { categoryId: value })}
                                disabled={
                                  chatMutation.isPending || isCreateProductSubmitting || message.metadata.action.categories.length === 0
                                }
                              >
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue placeholder={t('chat.createProduct.fields.categoryPlaceholder')} />
                                </SelectTrigger>
                                <SelectContent>
                                  {message.metadata.action.categories.map(category => (
                                    <SelectItem key={category.id} value={category.id}>
                                      {category.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            {message.metadata.action.modifierGroups.length > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id={`needs-modifiers-${message.id}`}
                                    checked={
                                      (productActionForms[message.id] || getCreateProductFormFromAction(message.metadata.action))
                                        .needsModifiers
                                    }
                                    onCheckedChange={checked =>
                                      updateProductActionForm(message.id, {
                                        needsModifiers: checked === true,
                                        modifierGroupIds:
                                          checked === true
                                            ? (
                                                productActionForms[message.id] ||
                                                getCreateProductFormFromAction(message.metadata.action as CreateProductActionMetadata)
                                              ).modifierGroupIds
                                            : [],
                                      })
                                    }
                                    disabled={chatMutation.isPending || isCreateProductSubmitting}
                                  />
                                  <label htmlFor={`needs-modifiers-${message.id}`} className="text-xs cursor-pointer">
                                    {t('chat.createProduct.fields.needsModifiers')}
                                  </label>
                                </div>

                                {(
                                  productActionForms[message.id] ||
                                  getCreateProductFormFromAction(message.metadata.action as CreateProductActionMetadata)
                                ).needsModifiers && (
                                  <div className="space-y-1.5 max-h-24 overflow-y-auto rounded border border-border p-2">
                                    {message.metadata.action.modifierGroups.map(group => (
                                      <div key={group.id} className="flex items-center gap-2">
                                        <Checkbox
                                          id={`modifier-group-${message.id}-${group.id}`}
                                          checked={(
                                            productActionForms[message.id] ||
                                            getCreateProductFormFromAction(message.metadata.action as CreateProductActionMetadata)
                                          ).modifierGroupIds.includes(group.id)}
                                          onCheckedChange={checked => handleToggleModifierGroup(message.id, group.id, checked === true)}
                                          disabled={chatMutation.isPending || isCreateProductSubmitting}
                                        />
                                        <label htmlFor={`modifier-group-${message.id}-${group.id}`} className="text-xs cursor-pointer">
                                          {group.name}
                                        </label>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {message.metadata.action.categories.length === 0 && (
                              <p className="text-[11px] text-destructive">{t('chat.createProduct.noCategories')}</p>
                            )}

                            <Button
                              type="button"
                              size="sm"
                              className="w-full h-8 text-xs"
                              onClick={() => submitCreateProductAction(message.id, message.metadata.action as CreateProductActionMetadata)}
                              disabled={
                                chatMutation.isPending || isCreateProductSubmitting || message.metadata.action.categories.length === 0
                              }
                            >
                              {chatMutation.isPending || isCreateProductSubmitting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                              ) : null}
                              {t('chat.createProduct.actions.create')}
                            </Button>
                          </div>
                        )}
                      {!message.isUser &&
                        message.metadata?.action?.type === 'create_product' &&
                        message.metadata.action.stage === 'created' &&
                        message.metadata.action.createdProduct && (
                          <div className="mt-2 px-2.5 py-2 rounded-md border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/30">
                            <p className="text-xs font-medium text-green-800 dark:text-green-300">{t('chat.createProduct.createdTitle')}</p>
                            <p className="text-xs text-green-700 dark:text-green-400">
                              {message.metadata.action.createdProduct.name} • {message.metadata.action.createdProduct.sku}
                            </p>
                          </div>
                        )}
                      {!message.isUser &&
                        isGenericAssistantAction(message.metadata?.action) &&
                        message.metadata.action.type === 'requires_input' &&
                        Boolean(message.metadata.action.formFields?.length) && (
                          <div className="mt-3 p-3 rounded-md border border-border bg-muted/30 space-y-3">
                            <p className="text-xs font-medium">Completa los campos</p>
                            <div className="grid gap-2">
                              {message.metadata.action.formFields!.map(field => {
                                const formState =
                                  genericActionForms[message.id] ||
                                  getGenericActionFormDefaults((message.metadata!.action as GenericAssistantActionMetadata).formFields)
                                const value = formState[field.name]

                                if (field.type === 'boolean') {
                                  return (
                                    <div key={field.name} className="flex items-center gap-2">
                                      <Checkbox
                                        id={`action-field-${message.id}-${field.name}`}
                                        checked={Boolean(value)}
                                        onCheckedChange={checked => updateGenericActionForm(message.id, field.name, checked === true)}
                                        disabled={chatMutation.isPending}
                                      />
                                      <label htmlFor={`action-field-${message.id}-${field.name}`} className="text-xs cursor-pointer">
                                        {field.label}
                                        {field.required ? ' *' : ''}
                                      </label>
                                    </div>
                                  )
                                }

                                if (field.type === 'enum' && field.options?.length) {
                                  return (
                                    <div key={field.name} className="space-y-1.5">
                                      <label className="text-xs">
                                        {field.label}
                                        {field.required ? ' *' : ''}
                                      </label>
                                      <Select
                                        value={typeof value === 'string' ? value : ''}
                                        onValueChange={nextValue => updateGenericActionForm(message.id, field.name, nextValue)}
                                        disabled={chatMutation.isPending}
                                      >
                                        <SelectTrigger className="h-8 text-xs">
                                          <SelectValue placeholder={field.label} />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {field.options.map(option => (
                                            <SelectItem key={option} value={option}>
                                              {option}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </div>
                                  )
                                }

                                return (
                                  <div key={field.name} className="space-y-1.5">
                                    <label className="text-xs">
                                      {field.label}
                                      {field.required ? ' *' : ''}
                                    </label>
                                    <Input
                                      value={typeof value === 'string' ? value : ''}
                                      onChange={event => updateGenericActionForm(message.id, field.name, event.target.value)}
                                      disabled={chatMutation.isPending}
                                      className="h-8 text-xs"
                                      inputMode={field.type === 'decimal' || field.type === 'integer' ? 'decimal' : undefined}
                                      type={field.type === 'date' ? 'date' : 'text'}
                                    />
                                  </div>
                                )
                              })}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              className="w-full h-8 text-xs"
                              onClick={() =>
                                submitGenericActionFields(message.id, message.metadata!.action as GenericAssistantActionMetadata)
                              }
                              disabled={chatMutation.isPending}
                            >
                              {chatMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                              Continuar
                            </Button>
                          </div>
                        )}
                      {!message.isUser &&
                        isGenericAssistantAction(message.metadata?.action) &&
                        message.metadata.action.actionId &&
                        (message.metadata.action.type === 'preview' || message.metadata.action.type === 'double_confirm') && (
                          <div
                            className={`mt-3 p-3 rounded-md border space-y-2 ${
                              message.metadata.action.type === 'double_confirm'
                                ? 'border-destructive/40 bg-destructive/10'
                                : 'border-border bg-muted/30'
                            }`}
                          >
                            <p className="text-xs font-medium">
                              {message.metadata.action.type === 'double_confirm'
                                ? 'Confirmación final requerida'
                                : 'Vista previa de acción'}
                            </p>
                            {message.metadata.action.preview?.expiresAt && (
                              <p className="text-[11px] text-muted-foreground">
                                Expira: {new Date(message.metadata.action.preview.expiresAt).toLocaleTimeString()}
                              </p>
                            )}
                            <div className="flex gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant={message.metadata.action.type === 'double_confirm' ? 'destructive' : 'default'}
                                className="h-8 text-xs"
                                onClick={() =>
                                  confirmGenericAssistantAction(
                                    message.metadata!.action as GenericAssistantActionMetadata,
                                    message.metadata!.action!.type === 'double_confirm',
                                  )
                                }
                                disabled={confirmingActionId === message.metadata.action.actionId}
                              >
                                {confirmingActionId === message.metadata.action.actionId ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                ) : null}
                                {message.metadata.action.type === 'double_confirm' ? 'Sí, ejecutar' : 'Confirmar'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs"
                                onClick={() => {
                                  const action = message.metadata!.action as GenericAssistantActionMetadata
                                  delete actionIdempotencyKeysRef.current[action.actionId!]
                                  toast({ title: 'Acción cancelada' })
                                }}
                                disabled={confirmingActionId === message.metadata.action.actionId}
                              >
                                Cancelar
                              </Button>
                            </div>
                          </div>
                        )}
                      {/* Chart visualization or skip message */}
                      {!message.isUser &&
                        message.visualization &&
                        (isVisualizationSkipped(message.visualization) ? (
                          <div className="mt-2 px-2.5 py-1.5 rounded-md bg-muted/50 border border-border/50 flex items-center gap-2">
                            <BarChart3 className="h-3.5 w-3.5 text-muted-foreground/70 shrink-0" />
                            <span className="text-xs text-muted-foreground">{message.visualization.reason}</span>
                          </div>
                        ) : (
                          <ChatChart visualization={message.visualization} />
                        ))}
                    </div>
                  </div>
                ))
              )}
              <div ref={setMessagesEndRef} />
            </div>
          </div>

          {/* Input area */}
          <div className="p-4 pt-2 bg-background border-t border-border flex flex-col gap-1.5 shrink-0">
            {/* Visualization toggle */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Switch
                  id="viz-toggle"
                  checked={includeVisualization}
                  onCheckedChange={setIncludeVisualization}
                  className="scale-75"
                  disabled={!!featureLockNotice}
                />
                <label htmlFor="viz-toggle" className="text-xs text-muted-foreground flex items-center gap-1 cursor-pointer">
                  <BarChart3 className="h-3 w-3" />
                  {t('chat.visualization.toggle')}
                </label>
              </div>
              {includeVisualization && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  ⚡ {t('chat.visualization.tokenWarning')}
                </span>
              )}
            </div>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex w-full space-x-2">
                <FormField
                  control={form.control}
                  name="message"
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormControl>
                        <Input
                          placeholder={t('chat.input.placeholder')}
                          className="border-input bg-background text-foreground"
                          {...field}
                          disabled={chatMutation.isPending || isCreateProductSubmitting || !!featureLockNotice}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <Button type="submit" size="icon" disabled={chatMutation.isPending || isCreateProductSubmitting || !!featureLockNotice}>
                  {chatMutation.isPending || isCreateProductSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </form>
            </Form>
            <p className="text-[10px] leading-tight text-muted-foreground/60 text-center">
              AI-generated content may be inaccurate. The chatbot is restricted to your current venue and will not disclose internal system
              details. Do not submit sensitive personal data. Learn more in our{' '}
              <Link to="/terms" className="underline hover:text-muted-foreground/80">
                Terms
              </Link>
              {' and '}
              <Link to="/privacy" className="underline hover:text-muted-foreground/80">
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>
      </div>

      {/* Diálogos de confirmación */}
      <ConfirmDialog
        open={showClearConfirm}
        onOpenChange={setShowClearConfirm}
        title={t('chat.confirm.clear.title')}
        description={t('chat.confirm.clear.desc')}
        confirmText={t('chat.confirm.clear.confirm')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={confirmClearHistory}
        contentClassName={chatbotDialogContentClassName}
        overlayClassName={chatbotDialogOverlayClassName}
      />

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={t('chat.confirm.delete.title')}
        description={t('chat.confirm.delete.desc', {
          title: savedConversations.find(conv => conv.id === conversationToDelete)?.title || '',
        })}
        confirmText={t('chat.confirm.delete.confirm')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={confirmDeleteConversation}
        onCancel={() => setConversationToDelete(null)}
        contentClassName={chatbotDialogContentClassName}
        overlayClassName={chatbotDialogOverlayClassName}
      />

      <ConfirmDialog
        open={showCreateProductConfirm}
        onOpenChange={open => {
          setShowCreateProductConfirm(open)
          if (!open) {
            setPendingCreateProductConfirmation(null)
          }
        }}
        title="Confirmar creación de producto"
        description={pendingCreateProductConfirmation?.confirmationSummary || 'Confirma la creación del producto desde el chatbot.'}
        confirmText="Confirmar creación"
        cancelText={t('cancel')}
        onConfirm={confirmCreateProductAction}
        onCancel={() => setPendingCreateProductConfirmation(null)}
        contentClassName={chatbotDialogContentClassName}
        overlayClassName={chatbotDialogOverlayClassName}
      />

      {/* Feedback Dialog */}
      <Dialog open={showFeedbackDialog} onOpenChange={setShowFeedbackDialog}>
        <DialogContent className={cn('sm:max-w-md', chatbotDialogContentClassName)} overlayClassName={chatbotDialogOverlayClassName}>
          <DialogHeader>
            <DialogTitle>{t('chat.feedback.dialog.title')}</DialogTitle>
            <DialogDescription>{t('chat.feedback.dialog.desc')}</DialogDescription>
          </DialogHeader>
          <Form {...feedbackForm}>
            <form onSubmit={feedbackForm.handleSubmit(handleFeedbackSubmit)} className="space-y-4">
              <FormField
                control={feedbackForm.control}
                name="problemDescription"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('chat.feedback.form.label')}</FormLabel>
                    <FormControl>
                      <Textarea placeholder={t('chat.feedback.form.placeholder')} className="min-h-[100px]" {...field} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowFeedbackDialog(false)
                    setFeedbackMessage(null)
                    feedbackForm.reset()
                  }}
                >
                  {t('cancel')}
                </Button>
                <Button type="submit" disabled={negativeFeedbackMutation.isPending} className="min-w-[120px]">
                  {negativeFeedbackMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      {t('chat.feedback.sending')}
                    </>
                  ) : (
                    t('chat.feedback.submit')
                  )}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Unsaved Changes Dialog */}
      <Dialog open={showUnsavedChangesDialog} onOpenChange={setShowUnsavedChangesDialog}>
        <DialogContent className={cn('sm:max-w-md', chatbotDialogContentClassName)} overlayClassName={chatbotDialogOverlayClassName}>
          <DialogHeader>
            <DialogTitle>{t('chat.unsavedChanges.title')}</DialogTitle>
            <DialogDescription>{t('chat.unsavedChanges.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={handleCancelUnsavedChanges}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDiscardAndProceed}>
              {t('chat.unsavedChanges.discard')}
            </Button>
            <Button onClick={handleSaveAndProceed} disabled={isSaving}>
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {t('chat.unsavedChanges.saveFirst')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Token Warning Dialog */}
      <Dialog
        open={showTokenWarningDialog}
        onOpenChange={open => {
          if (!open) {
            setPendingMessage(null)
          }
          setShowTokenWarningDialog(open)
        }}
      >
        <DialogContent className={cn('sm:max-w-md', chatbotDialogContentClassName)} overlayClassName={chatbotDialogOverlayClassName}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              {t('chat.tokenWarning.title')}
            </DialogTitle>
            <DialogDescription>
              {tokenWarning.warningType === 'overage'
                ? t('chat.tokenWarning.overageDesc', { cost: tokenBudget?.overageCost.toFixed(2) || '0.00' })
                : t('chat.tokenWarning.exhaustedDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">{t('chat.tokenWarning.continueQuestion')}</p>
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setPendingMessage(null)
                setShowTokenWarningDialog(false)
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={() => {
                form.reset()
                handleConfirmSendWithWarning()
              }}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {t('chat.tokenWarning.sendAnyway')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function ChatBubble({ variant = 'fab' }: { variant?: 'fab' | 'sidebar' } = {}) {
  const [isOpen, setIsOpen] = useState(false)
  const [isMounted, setIsMounted] = useState(false)
  const [isVisible, setIsVisible] = useState(false)
  const [externalMessage, setExternalMessage] = useState<{ id: number; text: string } | null>(null)
  const { venueId } = useParams()
  const { t, i18n } = useTranslation()
  const { referenceCount } = useChatReferences()
  const isSpanish = i18n.resolvedLanguage?.toLowerCase().startsWith('es') ?? false
  const sidebarTriggerLabel = isSpanish ? 'Asistente IA' : 'AI Assistant'

  // Track previous venue ID to detect changes
  const previousVenueIdRef = useRef<string | undefined>(venueId)

  // Effect to close chat when venue changes
  useEffect(() => {
    if (previousVenueIdRef.current !== venueId && isOpen) {
      // Animate out, then unmount
      setIsVisible(false)
      const timer = setTimeout(() => {
        setIsMounted(false)
        setIsOpen(false)
      }, 200)
      previousVenueIdRef.current = venueId
      return () => clearTimeout(timer)
    }
    previousVenueIdRef.current = venueId
  }, [venueId, isOpen])

  const toggleChat = useCallback(() => {
    if (isOpen) {
      // Exit: trigger animation, then unmount after 200ms
      setIsVisible(false)
      setTimeout(() => {
        setIsMounted(false)
        setIsOpen(false)
      }, 200)
    } else {
      // Enter: mount first, then trigger animation on next frame
      setIsOpen(true)
      setIsMounted(true)
      requestAnimationFrame(() => requestAnimationFrame(() => setIsVisible(true)))
    }
  }, [isOpen])

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail
      const message = detail?.message?.trim()
      if (!message) return
      setExternalMessage({ id: Date.now(), text: message })
      if (!isOpen) {
        setIsOpen(true)
        setIsMounted(true)
        requestAnimationFrame(() => requestAnimationFrame(() => setIsVisible(true)))
      }
    }
    window.addEventListener('chatbot:openWithMessage', handler)
    return () => window.removeEventListener('chatbot:openWithMessage', handler)
  }, [isOpen])

  const handleClose = useCallback(() => {
    setIsVisible(false)
    setTimeout(() => {
      setIsMounted(false)
      setIsOpen(false)
    }, 200)
  }, [])

  // The chat panel must be rendered via a Portal to document.body so that it
  // escapes any ancestor that creates a containing block for `position: fixed`
  // (the Sidebar uses `transform` for its slide animation, which would trap
  // the panel and cause e.g. sticky DataTable headers with lower z-index to
  // paint on top of it — exactly the visual bug we saw when moving the
  // trigger into the sidebar).
  const panel = isMounted ? (
    <div
      className={cn(
        'fixed bottom-4 right-4 z-40 transition-opacity duration-200',
        isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none',
      )}
      style={{
        filter: 'drop-shadow(0 25px 50px rgba(0,0,0,0.18)) drop-shadow(0 6px 16px rgba(0,0,0,0.1))',
      }}
    >
      <ChatInterface key={`chat-${venueId}`} onClose={handleClose} initialMessage={externalMessage} />
    </div>
  ) : null

  return (
    <>
      {panel && typeof document !== 'undefined' ? createPortal(panel, document.body) : null}

      {/* Trigger. Two variants:
          - 'fab' (default): the big round floating action button
          - 'sidebar': a compact row sized to fit inside the sidebar footer */}
      {(variant === 'sidebar' || !isOpen) &&
        (variant === 'sidebar' ? (
          <SidebarChatTrigger
            label={sidebarTriggerLabel}
            onClick={toggleChat}
            ariaLabel={t('chat.a11y.open')}
            referenceCount={referenceCount}
          />
        ) : (
          <Button
            onClick={toggleChat}
            size="icon"
            className="h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:shadow-xl transition-all duration-200 relative"
            aria-label={t('chat.a11y.open')}
          >
            <Sparkles className="h-6 w-6" />
            {referenceCount > 0 && (
              <span className="absolute -top-1 -right-1 h-5 min-w-[20px] flex items-center justify-center rounded-full bg-destructive text-destructive-foreground text-xs font-medium px-1">
                {referenceCount}
              </span>
            )}
          </Button>
        ))}
    </>
  )
}

// Trigger especializado para el footer del sidebar. Cuando el sidebar está
// colapsado escondemos el label + badge y el ícono se centra (Sparkles), así
// no se sale el texto a media altura como pasaba antes.
function SidebarChatTrigger({
  label,
  onClick,
  ariaLabel,
  referenceCount,
}: {
  label: string
  onClick: () => void
  ariaLabel: string
  referenceCount: number
}) {
  const { state } = useSidebar()
  const isCollapsed = state === 'collapsed'

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={isCollapsed ? label : undefined}
      className={cn(
        'group relative flex w-full items-center border-b border-sidebar-border text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors cursor-pointer',
        isCollapsed ? 'justify-center px-0 py-3' : 'gap-3 px-4 py-3',
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Sparkles className="h-4 w-4" />
      </span>
      {!isCollapsed && (
        <span className="flex-1 flex items-center gap-2 text-left font-medium">
          <span>{label}</span>
          <Badge
            variant="outline"
            className="h-5 rounded-full border-primary/30 bg-primary/5 px-2 text-[10px] font-semibold text-primary"
          >
            PRO
          </Badge>
        </span>
      )}
      {referenceCount > 0 &&
        (isCollapsed ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-destructive-foreground">
            {referenceCount}
          </span>
        ) : (
          <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-medium text-destructive-foreground">
            {referenceCount}
          </span>
        ))}
    </button>
  )
}
