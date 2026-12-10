import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Lock,
  MessageSquare,
  Mic,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { auth, FIREBASE_PROJECT_ID, googleProvider } from '../firebase';
import authHeroImg from '../assets/images/auth_hero_communication_1792852725005.jpg';
import emptyChatImg from '../assets/images/empty_chat_workspace_1792852724615.jpg';
import CircularCarousel, { CircularCarouselItem } from './reactbits/CircularCarousel';
import BlurText from './reactbits/BlurText';
import SpotlightCard from './reactbits/SpotlightCard';
import Magnet from './reactbits/Magnet';
import Dock from './reactbits/Dock';

export interface AuthScreenProps {
  onOpenAdmin?: () => void;
}

export function AuthScreen({ onOpenAdmin }: AuthScreenProps = {}) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailProviderDisabled, setEmailProviderDisabled] = useState(false);
  const [heroBroken, setHeroBroken] = useState(false);

  const carouselItems: CircularCarouselItem[] = [
    {
      alt: 'WhatsConnect live correspondence desk',
      src: authHeroImg,
      title: 'Instant Messaging',
      subtitle: 'Live sync, read receipts & typing',
    },
    {
      alt: 'Voice Note Waveform Studio',
      title: 'Voice Notes',
      subtitle: 'Record crisp audio with inline waveform & 2x playback',
      badge: 'Audio',
      gradient: 'linear-gradient(135deg, #064e3b 0%, #008069 55%, #10b981 100%)',
      icon: <Mic className="w-6 h-6 text-white" />,
    },
    {
      alt: 'HD Video & Audio Calls',
      title: 'HD Video Calls',
      subtitle: 'Real-time WebRTC calls across desktop & mobile',
      badge: 'WebRTC',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #065f46 60%, #059669 100%)',
      icon: <Video className="w-6 h-6 text-emerald-300" />,
    },
    {
      alt: 'Workspace correspondence card',
      src: emptyChatImg,
      title: 'Clean Workspace',
      subtitle: 'Zero clutter, built for speed',
    },
    {
      alt: 'Structured Data Packets',
      title: 'Data Packets',
      subtitle: 'Send JSON, SQL, links & files right in chat',
      badge: 'Transfer',
      gradient: 'linear-gradient(135deg, #0B3B31 0%, #0F766E 60%, #14B8A6 100%)',
      icon: <Database className="w-6 h-6 text-teal-100" />,
    },
    {
      alt: 'Group Channels & Security',
      title: 'Groups & Privacy',
      subtitle: 'SHA-256 contact isolation & group channels',
      badge: 'Encrypted Auth',
      gradient: 'linear-gradient(135deg, #111827 0%, #064e3b 55%, #047857 100%)',
      icon: <Users className="w-6 h-6 text-emerald-200" />,
    },
  ];

  const handleGoogleContinue = async () => {
    setBusy(true);
    setErrorMessage(null);
    setEmailProviderDisabled(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMessage('Google sign-in window was closed before completing login.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMessage('Sign-in popup was blocked by your browser. Please allow popups for this site.');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to sign in with Google right now.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    setEmailProviderDisabled(false);

    try {
      if (authTab === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 60) });
        }
        await sendEmailVerification(cred.user);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        setErrorMessage(
          'Email/Password sign-in is not yet enabled in your Firebase project. Continue with Google immediately, or enable Email/Password in Firebase Console.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setErrorMessage('Incorrect email or password. Try again or continue with Google.');
      } else if (code === 'auth/email-already-in-use') {
        setErrorMessage('An account already exists with this email. Switch to Sign In or continue with Google.');
      } else if (code === 'auth/weak-password') {
        setErrorMessage('Choose a password with at least 6 characters.');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F4F6F5] text-[#111B21] flex flex-col overflow-x-hidden">
      {/* Subtle drifting ambient background glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <motion.div
          animate={{ x: [0, 35, -20, 0], y: [0, -25, 20, 0], scale: [1, 1.08, 0.96, 1] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#008069]/10 blur-3xl"
        />
        <motion.div
          animate={{ x: [0, -40, 25, 0], y: [0, 30, -20, 0], scale: [1, 0.94, 1.08, 1] }}
          transition={{ duration: 19, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute top-1/3 -right-24 w-[28rem] h-[28rem] rounded-full bg-emerald-400/10 blur-3xl"
        />
      </div>

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="relative z-10 w-full bg-white/90 backdrop-blur-md border-b border-neutral-200 px-6 lg:px-12 py-4 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0B3B31] whitespace-nowrap shrink-0 group"
        >
          <motion.span
            animate={{ rotate: [0, -6, 6, 0] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
            className="w-8 h-8 rounded-xl bg-[#008069] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform"
          >
            <MessageSquare className="w-4 h-4" />
          </motion.span>
          <span>WhatsConnect</span>
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-600">
          <a
            href="#features"
            className="hover:text-[#008069] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Messaging
          </a>
          <a
            href="#data-transfer"
            className="hover:text-[#008069] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Data Packets
          </a>
          <a
            href="#security"
            className="hover:text-[#008069] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Security
          </a>
          <a
            href="#how-it-works"
            className="hover:text-[#008069] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <a
            href="https://github.com/Srijesh-K/PingReach/releases/tag/app-latest"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-neutral-700 hover:text-[#008069] flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 hover:bg-neutral-50 transition-colors cursor-pointer"
            title="Download PingReach Android APK"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#008069]" />
            <span className="hidden sm:inline">Get Android APK</span>
            <span className="sm:hidden">App</span>
          </a>
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="text-xs font-semibold text-neutral-600 hover:text-[#008069] flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-200 hover:bg-neutral-50 transition-colors cursor-pointer"
              title="Admin Portal (/admin)"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#008069]" />
              <span>Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleGoogleContinue}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#008069] hover:bg-[#006D59] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            Continue with Google
          </button>
        </div>
      </header>

      {/* Main 1440px Split Workspace */}
      <main
        id="top"
        className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-6 lg:px-12 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch"
      >
        {/* Left Column: Editorial Product Showcase */}
        <section className="lg:col-span-7 flex flex-col justify-between space-y-8">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="space-y-4 max-w-2xl"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E6F3F0] border border-[#008069]/20 text-xs font-semibold text-[#008069] tracking-wide uppercase">
              <motion.span
                animate={{ scale: [1, 1.25, 1], rotate: [0, 12, 0] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </motion.span>
              <span>Fast · Simple · Secure · Live</span>
            </div>
            <h1
              className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-[#111B21] leading-[1.15]"
              style={{ textWrap: 'balance' } as React.CSSProperties}
            >
              <BlurText text="Connect & chat instantly." animateBy="words" direction="top" delay={85} />
            </h1>
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-[52ch]">
              Sign in with Google. Message anyone, send voice notes, jump into video calls, and share files in real time.
            </p>
          </motion.div>

          {/* Studio Visual with Animated Floating Feature Badges */}
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.1, ease: 'easeOut' }}
            className="relative rounded-2xl overflow-hidden border border-neutral-200/90 bg-neutral-100 aspect-[16/10] shadow-lg shadow-emerald-950/5 group"
          >
            {!heroBroken ? (
              <img
                src={authHeroImg}
                alt="Minimalist oak desk workspace with tablet for direct messaging and correspondence"
                referrerPolicy="no-referrer"
                onError={() => setHeroBroken(true)}
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#E6F3F0] via-[#F4F6F5] to-[#E2ECE9] flex flex-col items-center justify-center p-8 text-center">
                <MessageSquare className="w-10 h-10 text-[#008069] mb-3" />
                <p className="text-sm font-semibold text-[#111B21]">
                  WhatsConnect Web Workspace
                </p>
                <p className="text-xs text-neutral-600 mt-1">
                  Real-time 1-to-1 conversations and structured data packets
                </p>
              </div>
            )}

            {/* Floating Live Voice Note Pill */}
            <motion.div
              animate={{ y: [0, -7, 0] }}
              transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
              className="hidden sm:flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/95 backdrop-blur-md border border-neutral-200/90 shadow-lg absolute top-4 left-4"
            >
              <span className="w-7 h-7 rounded-full bg-[#008069] text-white flex items-center justify-center shrink-0">
                <Mic className="w-3.5 h-3.5" />
              </span>
              <div className="flex items-end gap-[3px] h-4" aria-hidden="true">
                {[0.55, 0.95, 0.45, 0.85, 0.65, 1, 0.5].map((h, i) => (
                  <span
                    key={i}
                    className="w-[3px] rounded-full bg-[#008069] animate-eq-bar"
                    style={{ height: `${Math.round(h * 14)}px`, animationDelay: `${i * 0.12}s` }}
                  />
                ))}
              </div>
              <span className="text-[11px] font-semibold text-[#111B21] tabular-nums">Voice Note</span>
            </motion.div>

            {/* Floating Live Video Call Pill */}
            <motion.div
              animate={{ y: [0, 7, 0] }}
              transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
              className="hidden sm:flex items-center gap-2 px-3 py-2 rounded-xl bg-[#111B21]/90 backdrop-blur-md border border-white/15 shadow-lg absolute top-4 right-4 text-white"
            >
              <motion.span
                animate={{ scale: [1, 1.15, 1] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center"
              >
                <Video className="w-3.5 h-3.5" />
              </motion.span>
              <span className="text-[11px] font-semibold">HD Video &amp; Audio</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" aria-hidden="true" />
            </motion.div>

            {/* Floating Real-Time Send Badge */}
            <motion.div
              animate={{ x: [0, 5, 0], y: [0, -5, 0] }}
              transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay: 0.7 }}
              className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 backdrop-blur-md border border-emerald-200 shadow-md absolute bottom-20 right-4 text-[#008069]"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="text-[11px] font-semibold">Instant Delivery</span>
            </motion.div>

            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-6 text-white">
              <p className="text-sm font-semibold flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-400 shrink-0 animate-pulse" />
                <span>Built for fast personal chats, voice notes, video calls &amp; data handoffs</span>
              </p>
              <p className="text-xs text-white/80 mt-1">
                Live read receipts · Typing indicators · Voice waveforms · Instant file transfers
              </p>
            </div>
          </motion.div>

          {/* Animated Feature Highlights Strip with React Bits SpotlightCard */}
          <div
            id="features"
            className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-neutral-200"
          >
            <SpotlightCard
              id="how-it-works"
              className="p-3.5 rounded-xl bg-white/85 border border-neutral-200/80 hover:border-[#008069]/40 hover:shadow-md transition-all hover:-translate-y-1 space-y-1.5 group"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111B21]">
                <motion.span
                  whileHover={{ rotate: 12, scale: 1.15 }}
                  className="w-7 h-7 rounded-lg bg-[#E6F3F0] text-[#008069] flex items-center justify-center shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                </motion.span>
                <span>1-Click Google Login</span>
              </div>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Create a new account or sign back in automatically using verified Google Auth.
              </p>
            </SpotlightCard>

            <SpotlightCard
              id="data-transfer"
              className="p-3.5 rounded-xl bg-white/85 border border-neutral-200/80 hover:border-[#008069]/40 hover:shadow-md transition-all hover:-translate-y-1 space-y-1.5 group"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111B21]">
                <motion.span
                  animate={{ y: [0, -2, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                  className="w-7 h-7 rounded-lg bg-[#E6F3F0] text-[#008069] flex items-center justify-center shrink-0"
                >
                  <Database className="w-4 h-4" />
                </motion.span>
                <span>Voice, Media &amp; Data</span>
              </div>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Send voice notes, video calls, clickable links, code snippets, or files directly in chat.
              </p>
            </SpotlightCard>

            <SpotlightCard
              id="security"
              className="p-3.5 rounded-xl bg-white/85 border border-neutral-200/80 hover:border-[#008069]/40 hover:shadow-md transition-all hover:-translate-y-1 space-y-1.5 group"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111B21]">
                <motion.span
                  animate={{ scale: [1, 1.08, 1] }}
                  transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                  className="w-7 h-7 rounded-lg bg-[#E6F3F0] text-[#008069] flex items-center justify-center shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                </motion.span>
                <span>Private Email Isolation</span>
              </div>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Find contacts via SHA-256 email hash or handle without exposing private directories.
              </p>
            </SpotlightCard>
          </div>
        </section>

        {/* Right Column: Authentication Card */}
        <motion.section
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, delay: 0.12, ease: 'easeOut' }}
          className="lg:col-span-5 flex flex-col justify-center"
        >
          <div className="bg-white/95 backdrop-blur-sm border border-neutral-200 rounded-2xl p-7 sm:p-9 space-y-6 shadow-xl shadow-emerald-950/5 hover:border-[#008069]/35 transition-colors">
            {/* Segmented Mode Control */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F0F2F5] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setErrorMessage(null);
                }}
                className={`py-2 px-4 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  authTab === 'signin'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setErrorMessage(null);
                }}
                className={`py-2 px-4 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  authTab === 'signup'
                    ? 'bg-white text-[#111B21] shadow-xs'
                    : 'text-neutral-600 hover:text-[#111B21]'
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight text-[#111B21]">
                {authTab === 'signin' ? 'Welcome to WhatsConnect' : 'Create your WhatsConnect account'}
              </h2>
              <p className="text-sm text-neutral-600">
                {authTab === 'signin'
                  ? 'Continue with your Google account to open your conversations and shared data.'
                  : 'Get started in seconds with Google to receive your unique handle and start messaging.'}
              </p>
            </div>

            {/* Primary Google Authentication CTA wrapped in Magnet */}
            <div className="space-y-3">
              <Magnet padding={55} magnetStrength={6} className="w-full">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.985 }}
                  onClick={handleGoogleContinue}
                  disabled={busy}
                  className="w-full py-3 px-4 bg-[#008069] hover:bg-[#006D59] text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-md shadow-[#008069]/20 group"
                >
                  <span className="w-5 h-5 rounded-sm bg-white flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  </span>
                  <span>
                    {busy
                      ? 'Connecting to Google...'
                      : authTab === 'signin'
                        ? 'Continue with Google'
                        : 'Sign up with Google'}
                  </span>
                  <ArrowRight className="w-4 h-4 ml-auto opacity-80 group-hover:translate-x-1 transition-transform" />
                </motion.button>
              </Magnet>

              <p className="text-xs text-neutral-500 text-center">
                Works for both new and existing users · Verified Google account
              </p>
            </div>

            {/* Optional Email/Password Accordion */}
            <div className="pt-2 border-t border-neutral-200 space-y-4">
              <button
                type="button"
                onClick={() => setShowEmailForm((prev) => !prev)}
                className="w-full text-xs font-medium text-neutral-600 hover:text-[#008069] transition-colors flex items-center justify-between py-1 cursor-pointer"
              >
                <span>
                  {showEmailForm
                    ? 'Hide email & password option'
                    : authTab === 'signin'
                      ? 'Or sign in with email & password'
                      : 'Or create account with email & password'}
                </span>
                <span className="text-neutral-400">{showEmailForm ? '−' : '+'}</span>
              </button>

              <AnimatePresence initial={false}>
              {showEmailForm && (
                <motion.form
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                  onSubmit={handleEmailSubmit}
                  className="space-y-3.5 overflow-hidden"
                >
                  {authTab === 'signup' && (
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Your Name
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={60}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Srijesh Nair"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={254}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-lg focus:outline-none focus:border-[#008069]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 px-4 bg-[#111B21] hover:bg-neutral-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {authTab === 'signin' ? 'Sign In with Email' : 'Create Email Account'}
                  </button>
                </motion.form>
              )}
              </AnimatePresence>
            </div>

            {errorMessage && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
                <p className="font-medium">{errorMessage}</p>
                {emailProviderDisabled && (
                  <div className="text-[11px] text-red-700 space-y-1 pt-1 border-t border-red-200">
                    <p className="font-semibold">To enable Email/Password in Firebase Console:</p>
                    <p>
                      1. Open{' '}
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline font-medium"
                      >
                        Firebase Authentication Providers
                      </a>
                      .
                    </p>
                    <p>2. Select Email/Password, toggle Enable, and click Save.</p>
                  </div>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-500">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-3.5 h-3.5 text-[#008069] shrink-0" />
                <span className="truncate">Messages and data packets are access-controlled.</span>
              </div>
              {onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="text-neutral-400 hover:text-[#008069] transition-colors flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer ml-3 shrink-0"
                  title="Admin Portal (/admin)"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#008069]" />
                  <span>Admin</span>
                </button>
              )}
            </div>
          </div>
        </motion.section>
      </main>

      {/* Interactive 3D CircularCarousel & Magnifying Dock Showcase */}
      <section className="relative z-10 max-w-[1360px] w-full mx-auto px-6 lg:px-12 pb-14 pt-2 space-y-6">
        <div className="rounded-3xl bg-[#0B1F1A] border border-emerald-900/60 shadow-2xl overflow-hidden px-4 sm:px-8 pt-7 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
                Interactive 3D Preview
              </p>
              <h3 className="text-lg sm:text-xl font-bold text-white">
                Drag, spin, or click any card to explore WhatsConnect
              </h3>
            </div>
            <span className="text-xs text-emerald-200/70">
              Drag to rotate · Hover to pause · Click card to focus
            </span>
          </div>

          <div className="w-full h-[360px] sm:h-[400px] relative">
            <CircularCarousel
              items={carouselItems}
              preset="cylinder"
              intro="rise"
              cardWidth={210}
              aspectRatio={1}
              speed={14}
              captions
              gap={25}
              tilt={-5}
              curve={1}
              perspective={2500}
              autoplay="drift"
              interval={3}
              direction="left"
              momentum={0.6}
              snap
              pauseOnHover
              focusOnClick
              draggable
              parallax={0.3}
              stretch={0.5}
              fadeColor="#000000"
              depthFade={0.55}
              innerShade={0.6}
              cornerRadius={14}
            />
          </div>

          <div className="flex justify-center pt-2">
            <Dock
              items={[
                {
                  id: 'msg',
                  label: 'Instant Chat',
                  icon: <MessageSquare className="w-4 h-4" />,
                  onClick: () => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' }),
                },
                {
                  id: 'voice',
                  label: 'Voice Notes',
                  icon: <Mic className="w-4 h-4" />,
                  onClick: () => document.getElementById('data-transfer')?.scrollIntoView({ behavior: 'smooth' }),
                },
                {
                  id: 'video',
                  label: 'HD Video Calls',
                  icon: <Video className="w-4 h-4" />,
                  onClick: () => document.getElementById('data-transfer')?.scrollIntoView({ behavior: 'smooth' }),
                },
                {
                  id: 'data',
                  label: 'Data Packets',
                  icon: <Database className="w-4 h-4" />,
                  onClick: () => document.getElementById('data-transfer')?.scrollIntoView({ behavior: 'smooth' }),
                },
                {
                  id: 'sec',
                  label: 'Private Auth',
                  icon: <ShieldCheck className="w-4 h-4" />,
                  onClick: () => document.getElementById('security')?.scrollIntoView({ behavior: 'smooth' }),
                },
              ]}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
