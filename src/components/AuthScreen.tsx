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
  CheckCheck,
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

  const carouselItems: CircularCarouselItem[] = [
    {
      alt: 'Instant Messaging',
      title: 'Live Messaging',
      subtitle: 'Read receipts, edits, replies & emoji reactions in real time',
      badge: 'Real-Time',
      gradient: 'linear-gradient(145deg, #064e3b 0%, #008069 58%, #10b981 100%)',
      icon: <MessageSquare className="w-6 h-6 text-white" />,
    },
    {
      alt: 'Voice Note Waveform Studio',
      title: 'Voice Notes',
      subtitle: '16kHz studio audio with interactive waveform & 2× speed',
      badge: 'Audio',
      gradient: 'linear-gradient(145deg, #0b2e26 0%, #047857 60%, #34d399 100%)',
      icon: <Mic className="w-6 h-6 text-white" />,
    },
    {
      alt: 'HD Video and Audio Calls',
      title: 'HD Video Calls',
      subtitle: 'Crystal-clear WebRTC calling across desktop & mobile',
      badge: 'WebRTC',
      gradient: 'linear-gradient(145deg, #0f172a 0%, #065f46 58%, #059669 100%)',
      icon: <Video className="w-6 h-6 text-emerald-300" />,
    },
    {
      alt: 'Structured Data Packets',
      title: 'Data Packets',
      subtitle: 'Share JSON, SQL, links & files cleanly inside chat',
      badge: 'Transfer',
      gradient: 'linear-gradient(145deg, #0B3B31 0%, #0F766E 60%, #14B8A6 100%)',
      icon: <Database className="w-6 h-6 text-teal-100" />,
    },
    {
      alt: 'Group Channels',
      title: 'Group Channels',
      subtitle: 'Multi-member rooms with typing indicators & unread counts',
      badge: 'Teams',
      gradient: 'linear-gradient(145deg, #111827 0%, #064e3b 55%, #047857 100%)',
      icon: <Users className="w-6 h-6 text-emerald-200" />,
    },
    {
      alt: 'Private Contact Isolation',
      title: 'SHA-256 Privacy',
      subtitle: 'Connect by handle or hashed lookup without directory leaks',
      badge: 'Protected',
      gradient: 'linear-gradient(145deg, #052e16 0%, #115e59 58%, #0d9488 100%)',
      icon: <ShieldCheck className="w-6 h-6 text-emerald-200" />,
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

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div id="top" className="min-h-screen bg-[#F4F6F5] text-[#111B21] flex flex-col">
      {/* Dark Emerald Obsidian Hero + Floating Glass Nav + Above-the-Fold 3D Stage */}
      <div className="relative bg-gradient-to-br from-[#051410] via-[#09241D] to-[#0E3329] text-white overflow-hidden">
        {/* Ambient Moving Orbs & Grid Texture */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <motion.div
            animate={{ x: [0, 45, -25, 0], y: [0, -30, 20, 0], scale: [1, 1.1, 0.95, 1] }}
            transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -top-28 -left-24 w-[28rem] h-[28rem] rounded-full bg-emerald-500/20 blur-3xl"
          />
          <motion.div
            animate={{ x: [0, -40, 25, 0], y: [0, 35, -20, 0], scale: [1, 0.92, 1.08, 1] }}
            transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -bottom-24 right-0 w-[30rem] h-[30rem] rounded-full bg-teal-400/15 blur-3xl"
          />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage: 'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
              backgroundSize: '26px 26px',
            }}
          />
        </div>

        {/* Floating Glass Pill Header */}
        <div className="relative z-20 max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 pt-4 sm:pt-6">
          <header className="w-full rounded-2xl bg-white/10 backdrop-blur-xl border border-white/15 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shadow-xl shadow-black/20">
            <a
              href="#top"
              className="flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 group"
            >
              <motion.span
                animate={{ rotate: [0, -6, 6, 0] }}
                transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                className="w-8 h-8 rounded-xl bg-emerald-500 text-[#051410] flex items-center justify-center shadow-md group-hover:scale-105 transition-transform"
              >
                <MessageSquare className="w-4 h-4" />
              </motion.span>
              <span>WhatsConnect</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
            </a>

            <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-emerald-100/80">
              <button
                type="button"
                onClick={() => scrollToSection('showcase-3d')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                3D Preview
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('capabilities')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Capabilities
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('security')}
                className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Privacy
              </button>
            </nav>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <a
                href="https://github.com/Srijesh-K/PingReach/releases/tag/app-latest"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-white/90 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                title="Download PingReach Android APK"
              >
                <Smartphone className="w-3.5 h-3.5 text-emerald-300" />
                <span className="hidden sm:inline">Android APK</span>
                <span className="sm:hidden">App</span>
              </a>
              {onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="text-xs font-semibold text-white/90 hover:text-white flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors cursor-pointer"
                  title="Admin Portal (/admin)"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="hidden sm:inline">Admin</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleGoogleContinue}
                disabled={busy}
                className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#051410] bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 shadow-md shadow-emerald-500/20"
              >
                Get Started
              </button>
            </div>
          </header>
        </div>

        {/* Main Hero Grid: Left Interactive 3D Stage + Right Elevated Auth Card */}
        <main className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left 7 Cols: Headline + Interactive 3D CircularCarousel + Dock */}
          <section className="lg:col-span-7 flex flex-col space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-400/15 border border-emerald-400/30 text-xs font-semibold text-emerald-300 tracking-wide uppercase">
                <motion.span
                  animate={{ scale: [1, 1.25, 1], rotate: [0, 15, 0] }}
                  transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </motion.span>
                <span>Live Chat · Voice Notes · HD Video · Data Packets</span>
              </div>

              <h1
                className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1]"
                style={{ textWrap: 'balance' } as React.CSSProperties}
              >
                <BlurText text="Talk, stream & share without friction." animateBy="words" direction="top" delay={75} />
              </h1>

              <p className="text-sm sm:text-base text-emerald-100/75 leading-relaxed max-w-[54ch]">
                Drag or click the 3D showcase below. Connect in seconds with Google, record studio voice notes, place video calls, and transfer data packets cleanly.
              </p>
            </div>

            {/* 3D CircularCarousel Right Above the Fold */}
            <div
              id="showcase-3d"
              className="relative rounded-3xl bg-black/25 backdrop-blur-md border border-white/10 px-3 pt-4 pb-5 shadow-2xl"
            >
              {/* Floating Live Activity Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1">
                <span className="inline-flex items-center gap-2 text-[11px] font-semibold text-emerald-200/80">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" aria-hidden="true" />
                  <span>Interactive 3D Ring — drag to spin, click any card</span>
                </span>
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/90 font-mono">
                  <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
                    {[0.5, 1, 0.4, 0.85, 0.6].map((h, i) => (
                      <span
                        key={i}
                        className="w-[2.5px] rounded-full bg-emerald-400 animate-eq-bar"
                        style={{ height: `${Math.round(h * 11)}px`, animationDelay: `${i * 0.12}s` }}
                      />
                    ))}
                  </span>
                  <span>Live Sync</span>
                </div>
              </div>

              <div className="w-full h-[290px] sm:h-[320px] relative">
                <CircularCarousel
                  items={carouselItems}
                  preset="cylinder"
                  intro="rise"
                  cardWidth={205}
                  aspectRatio={1}
                  speed={14}
                  captions={false}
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

              {/* Centered Magnifying Dock */}
              <div className="flex justify-center pt-1">
                <Dock
                  items={[
                    {
                      id: 'dock-chat',
                      label: 'Live Messaging',
                      icon: <MessageSquare className="w-4 h-4" />,
                      onClick: () => scrollToSection('capabilities'),
                    },
                    {
                      id: 'dock-voice',
                      label: 'Voice Notes',
                      icon: <Mic className="w-4 h-4" />,
                      onClick: () => scrollToSection('capabilities'),
                    },
                    {
                      id: 'dock-video',
                      label: 'HD Video Calls',
                      icon: <Video className="w-4 h-4" />,
                      onClick: () => scrollToSection('capabilities'),
                    },
                    {
                      id: 'dock-data',
                      label: 'Data Packets',
                      icon: <Database className="w-4 h-4" />,
                      onClick: () => scrollToSection('capabilities'),
                    },
                    {
                      id: 'dock-privacy',
                      label: 'Private Auth',
                      icon: <ShieldCheck className="w-4 h-4" />,
                      onClick: () => scrollToSection('security'),
                    },
                  ]}
                />
              </div>
            </div>
          </section>

          {/* Right 5 Cols: High-Contrast Elevated Sign-In Panel */}
          <motion.section
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1, ease: 'easeOut' }}
            className="lg:col-span-5 flex flex-col justify-center"
          >
            <div className="bg-white text-[#111B21] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl shadow-black/35 border border-white/60">
              {/* Segmented Mode Control with Animated Pill */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F0F2F5] rounded-xl relative">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setErrorMessage(null);
                  }}
                  className={`relative z-10 py-2 px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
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
                  className={`relative z-10 py-2 px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    authTab === 'signup'
                      ? 'bg-white text-[#111B21] shadow-xs'
                      : 'text-neutral-600 hover:text-[#111B21]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#008069] uppercase tracking-wider">
                  <Zap className="w-3.5 h-3.5 animate-pulse" />
                  <span>Instant Workspace Access</span>
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-[#111B21]">
                  {authTab === 'signin' ? 'Welcome back' : 'Create your account'}
                </h2>
                <p className="text-sm text-neutral-600">
                  {authTab === 'signin'
                    ? 'Sign in with Google to sync your chats, voice notes, and calls.'
                    : 'Claim your unique @handle and start messaging in seconds.'}
                </p>
              </div>

              {/* Primary Google CTA wrapped in Magnet */}
              <div className="space-y-3">
                <Magnet padding={50} magnetStrength={6} className="w-full">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.985 }}
                    onClick={handleGoogleContinue}
                    disabled={busy}
                    className="w-full py-3.5 px-4 bg-[#008069] hover:bg-[#006D59] text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-lg shadow-[#008069]/25 group"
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
                  Verified Google Auth · Works for new and returning users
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
                            className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-xl focus:outline-none focus:border-[#008069]"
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
                          className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-xl focus:outline-none focus:border-[#008069]"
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
                          className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAF9] border border-neutral-300 rounded-xl focus:outline-none focus:border-[#008069]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full py-2.5 px-4 bg-[#111B21] hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {authTab === 'signin' ? 'Sign In with Email' : 'Create Email Account'}
                      </button>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>

              {errorMessage && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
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
                  <span className="truncate">Access-controlled messaging &amp; data packets</span>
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
      </div>

      {/* Bento Capabilities Grid (SpotlightCard Architecture) */}
      <section
        id="capabilities"
        className="max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-12 sm:py-16 space-y-8"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#008069]">
              Built for Real Conversations
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111B21]">
              Everything you need in one workspace
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-neutral-600 max-w-md">
            Hover across each card to reveal the interactive spotlight and live animated previews.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
          {/* Wide Bento Card 1: Voice & Live Chat */}
          <SpotlightCard className="md:col-span-4 rounded-2xl bg-white border border-neutral-200 p-6 shadow-xs hover:shadow-md transition-all">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-md">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#E6F3F0] text-[#008069] text-xs font-semibold">
                  <Mic className="w-3.5 h-3.5" />
                  <span>Studio Voice &amp; Instant Chat</span>
                </div>
                <h3 className="text-lg font-bold text-[#111B21]">
                  Live typing indicators, voice waveforms &amp; instant reactions
                </h3>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  Record crisp voice messages with inline speed controls (`1× / 1.5× / 2×`), edit sent texts, reply in threads, and react with any device emoji.
                </p>
              </div>

              {/* Animated Live Chat & Voice Micro-Preview */}
              <div className="shrink-0 w-full sm:w-64 rounded-xl bg-[#F4F6F5] border border-neutral-200 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 bg-white rounded-lg px-3 py-2 border border-neutral-200/80 shadow-2xs">
                  <span className="w-6 h-6 rounded-full bg-[#008069] text-white flex items-center justify-center shrink-0">
                    <Mic className="w-3 h-3" />
                  </span>
                  <div className="flex items-end gap-[2.5px] h-4 flex-1" aria-hidden="true">
                    {[0.4, 0.9, 0.55, 1, 0.7, 0.45, 0.85, 0.6, 0.95, 0.5].map((h, i) => (
                      <span
                        key={i}
                        className="flex-1 rounded-full bg-[#008069] animate-eq-bar"
                        style={{ height: `${Math.round(h * 14)}px`, animationDelay: `${i * 0.1}s` }}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-mono font-bold text-[#008069]">1.5×</span>
                </div>

                <div className="flex items-center justify-between bg-[#D9FDD3] rounded-lg px-3 py-2 text-[11px] text-[#111B21]">
                  <span className="font-medium">Ready to jump on a call?</span>
                  <CheckCheck className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-neutral-200 text-[10px] text-[#008069] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-typing-dot" />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-typing-dot"
                    style={{ animationDelay: '0.15s' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#008069] animate-typing-dot"
                    style={{ animationDelay: '0.3s' }}
                  />
                  <span className="ml-1">typing...</span>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Bento Card 2: Video Calls */}
          <SpotlightCard className="md:col-span-2 rounded-2xl bg-white border border-neutral-200 p-6 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <motion.span
                animate={{ scale: [1, 1.08, 1] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                className="w-10 h-10 rounded-xl bg-[#E6F3F0] text-[#008069] flex items-center justify-center"
              >
                <Video className="w-5 h-5" />
              </motion.span>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-50 text-[#008069] border border-emerald-200">
                TURN + ICE Ready
              </span>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-[#111B21]">HD Audio &amp; Video Calls</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Place direct 1-on-1 calls across Wi-Fi and mobile networks with camera switch &amp; floating PiP mode.
              </p>
            </div>
          </SpotlightCard>

          {/* Bento Card 3: Structured Data & File Handoffs */}
          <SpotlightCard className="md:col-span-2 rounded-2xl bg-white border border-neutral-200 p-6 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <motion.span
                animate={{ y: [0, -3, 0] }}
                transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
                className="w-10 h-10 rounded-xl bg-[#E6F3F0] text-[#008069] flex items-center justify-center"
              >
                <Database className="w-5 h-5" />
              </motion.span>
              <Send className="w-4 h-4 text-[#008069]" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-[#111B21]">Files &amp; Data Packets</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Send clickable link blocks, formatted JSON/SQL snippets, images, audio, and direct file downloads.
              </p>
            </div>
          </SpotlightCard>

          {/* Wide Bento Card 4: Privacy & Security */}
          <SpotlightCard
            id="security"
            className="md:col-span-4 rounded-2xl bg-[#0B1F1A] text-white border border-emerald-900/70 p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-6"
            spotlightColor="rgba(52, 211, 153, 0.18)"
          >
            <div className="space-y-2 max-w-lg">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-400/15 text-emerald-300 text-xs font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Private Email &amp; Block Controls</span>
              </div>
              <h3 className="text-lg font-bold text-white">
                SHA-256 hashed contact discovery with full block/unblock protection
              </h3>
              <p className="text-xs sm:text-sm text-emerald-100/75 leading-relaxed">
                No public user scraping. Find contacts only by exact handle or SHA-256 email hash, with real-time block enforcement across chats and calls.
              </p>
            </div>

            <div className="shrink-0 flex flex-col gap-2 text-xs text-emerald-200/90 font-mono bg-white/5 border border-white/10 rounded-xl p-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Verified Firebase Auth</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Firestore Rule Validated</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Cross-Device Sync</span>
              </div>
            </div>
          </SpotlightCard>
        </div>
      </section>
    </div>
  );
}
