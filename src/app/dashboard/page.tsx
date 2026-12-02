'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage } from '../../lib/firebase';
import { CALLER_THEMES } from '../../lib/callerThemes';
import {
  Channel,
  ClientAccount,
  MediaItem,
  MediaType,
  Screen,
  ScreenCommand,
  ScreenRotation,
  UserProfile,
} from '../../types/signage';

function extractYoutubeId(url: string): string | null {
  const regExp =
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/;
  const match = url.match(regExp);
  return match ? match[1] : null;
}

export default function DashboardPage() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);

  const [clients, setClients] = useState<ClientAccount[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [screens, setScreens] = useState<Screen[]>([]);
  const [activeTab, setActiveTab] = useState<'control' | 'editor' | 'clients'>('control');
  const [selectedClientFilter, setSelectedClientFilter] = useState<string>('all');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');

  const [nowTs, setNowTs] = useState<number>(0);

  const [newClientName, setNewClientName] = useState<string>('');
  const [newClientEmail, setNewClientEmail] = useState<string>('');

  const [newChannelName, setNewChannelName] = useState<string>('');
  const [newChannelClientId, setNewChannelClientId] = useState<string>('');

  const [mediaTitle, setMediaTitle] = useState<string>('');
  const [mediaType, setMediaType] = useState<MediaType>('image');
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [mediaDuration, setMediaDuration] = useState<number>(10);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pairCodeInput, setPairCodeInput] = useState<string>('');
  const [pairNameInput, setPairNameInput] = useState<string>('');
  const [pairClientIdInput, setPairClientIdInput] = useState<string>('');

  const [previewOrientation, setPreviewOrientation] = useState<'16:9' | '9:16'>('16:9');
  const [previewIndex, setPreviewIndex] = useState<number>(0);
  const [previewPaused, setPreviewPaused] = useState<boolean>(false);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    setNowTs(Date.now());
    const interval = setInterval(() => setNowTs(Date.now()), 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        setProfile(null);
        setAuthLoading(false);
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
          const data = userSnap.data() as UserProfile;
          setProfile({ ...data, uid: user.uid });
          if (data.role === 'client' && data.clientId) {
            setSelectedClientFilter(data.clientId);
          }
        } else {
          const defaultProfile: UserProfile = {
            uid: user.uid,
            email: user.email || '',
            role: 'agency',
            name: 'Agencia Master',
          };
          await setDoc(userRef, defaultProfile);
          setProfile(defaultProfile);
        }
      } catch {
        setProfile({
          uid: user.uid,
          email: user.email || '',
          role: 'agency',
        });
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authUser || !profile) return;

    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      setClients(
        snap.docs.map((d) => ({ ...(d.data() as Omit<ClientAccount, 'id'>), id: d.id }))
      );
    });

    const unsubChannels = onSnapshot(collection(db, 'channels'), (snap) => {
      setChannels(
        snap.docs.map((d) => ({ ...(d.data() as Omit<Channel, 'id'>), id: d.id }))
      );
    });

    const unsubScreens = onSnapshot(collection(db, 'screens'), (snap) => {
      setScreens(snap.docs.map((d) => ({ ...(d.data() as Omit<Screen, 'id'>), id: d.id })));
    });

    return () => {
      unsubClients();
      unsubChannels();
      unsubScreens();
    };
  }, [authUser, profile]);

  const isAgency = profile?.role === 'agency';

  const visibleChannels = useMemo(() => {
    if (!isAgency && profile?.clientId) {
      return channels.filter((c) => c.clientId === profile.clientId);
    }
    if (selectedClientFilter !== 'all') {
      return channels.filter((c) => c.clientId === selectedClientFilter);
    }
    return channels;
  }, [channels, isAgency, profile?.clientId, selectedClientFilter]);

  const visibleScreens = useMemo(() => {
    const pairedOnly = screens.filter((s) => s.isPaired);
    if (!isAgency && profile?.clientId) {
      return pairedOnly.filter((s) => s.clientId === profile.clientId);
    }
    if (selectedClientFilter !== 'all') {
      return pairedOnly.filter((s) => s.clientId === selectedClientFilter);
    }
    return pairedOnly;
  }, [screens, isAgency, profile?.clientId, selectedClientFilter]);

  useEffect(() => {
    if (visibleChannels.length === 0) {
      setSelectedChannelId('');
      return;
    }
    if (!visibleChannels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(visibleChannels[0].id);
    }
  }, [visibleChannels, selectedChannelId]);

  const activeChannel = useMemo(
    () => visibleChannels.find((c) => c.id === selectedChannelId) || null,
    [visibleChannels, selectedChannelId]
  );

  const sortedItems = useMemo(() => {
    if (!activeChannel?.items) return [];
    return [...activeChannel.items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [activeChannel]);

  useEffect(() => {
    if (previewPaused || sortedItems.length <= 1) return;
    const current = sortedItems[previewIndex % sortedItems.length];
    const ms = Math.max(3, Number(current?.duration) || 8) * 1000;
    const timer = setTimeout(() => {
      setPreviewIndex((prev) => (prev + 1) % sortedItems.length);
    }, ms);
    return () => clearTimeout(timer);
  }, [previewPaused, sortedItems, previewIndex]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
    } catch {
      setLoginError('Credenciales inválidas.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim() || !authUser) return;
    try {
      const docRef = await addDoc(collection(db, 'clients'), {
        name: newClientName.trim(),
        email: newClientEmail.trim().toLowerCase(),
        ownerUid: authUser.uid,
        active: true,
        createdAt: Date.now(),
      });
      setNewClientName('');
      setNewClientEmail('');
      setSelectedClientFilter(docRef.id);
      showToast('ok', 'Comercio registrado');
    } catch {
      showToast('err', 'No se pudo registrar el comercio');
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    const targetClientId = isAgency
      ? newChannelClientId || (selectedClientFilter !== 'all' ? selectedClientFilter : '')
      : profile?.clientId || '';

    try {
      const docRef = await addDoc(collection(db, 'channels'), {
        name: newChannelName.trim(),
        items: [],
        clientId: targetClientId,
      });
      setNewChannelName('');
      setSelectedChannelId(docRef.id);
      showToast('ok', 'Canal creado');
    } catch {
      showToast('err', 'Error al crear el canal');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    setMediaType(isVideo ? 'video' : 'image');
    if (!mediaTitle.trim()) {
      setMediaTitle(file.name.replace(/\.[^/.]+$/, ''));
    }

    const storageRef = ref(storage, `signage-media/${Date.now()}-${file.name}`);
    const task = uploadBytesResumable(storageRef, file);

    task.on(
      'state_changed',
      (snap) => {
        const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
        setUploadProgress(pct);
      },
      () => {
        setUploadProgress(null);
        showToast('err', 'Error al subir archivo');
      },
      async () => {
        const downloadUrl = await getDownloadURL(task.snapshot.ref);
        setMediaUrl(downloadUrl);
        setUploadProgress(null);
        showToast('ok', 'Archivo cargado');
      }
    );
  };

  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel || !mediaTitle.trim() || !mediaUrl.trim()) return;

    let ytId: string | undefined;
    if (mediaType === 'youtube') {
      const extracted = extractYoutubeId(mediaUrl.trim());
      if (!extracted) {
        showToast('err', 'Enlace de YouTube no válido');
        return;
      }
      ytId = extracted;
    }

    const newItem: MediaItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: mediaTitle.trim(),
      type: mediaType,
      url: mediaUrl.trim(),
      ...(ytId ? { youtubeId: ytId } : {}),
      duration: Math.max(3, Number(mediaDuration) || 10),
      order: sortedItems.length,
      createdBy: isAgency ? 'agency' : 'client',
    };

    try {
      await updateDoc(doc(db, 'channels', activeChannel.id), {
        items: [...sortedItems, newItem],
      });
      setMediaTitle('');
      setMediaUrl('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast('ok', 'Pieza agregada a la lista');
    } catch {
      showToast('err', 'No se pudo guardar la pieza');
    }
  };

  const handleMoveItem = async (index: number, direction: -1 | 1) => {
    if (!activeChannel) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedItems.length) return;

    const item = sortedItems[index];
    if (!isAgency && item.createdBy === 'agency') {
      showToast('err', 'Espacio reservado por la Agencia');
      return;
    }

    const copy = [...sortedItems];
    const [removed] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, removed);
    const reordered = copy.map((it, idx) => ({ ...it, order: idx }));

    await updateDoc(doc(db, 'channels', activeChannel.id), { items: reordered });
  };

  const handleDeleteItem = async (item: MediaItem) => {
    if (!activeChannel) return;
    if (!isAgency && item.createdBy === 'agency') {
      showToast('err', 'No podés eliminar una pauta de Agencia');
      return;
    }

    const filtered = sortedItems
      .filter((it) => it.id !== item.id)
      .map((it, idx) => ({ ...it, order: idx }));

    await updateDoc(doc(db, 'channels', activeChannel.id), { items: filtered });
    showToast('ok', 'Pieza quitada');
  };

  const handleBroadcastAgencyItem = async (item: MediaItem) => {
    if (!isAgency) return;
    try {
      let updatedCount = 0;
      for (const ch of channels) {
        if (ch.id === activeChannel?.id) continue;
        const existing = ch.items || [];
        if (existing.some((it) => it.url === item.url && it.title === item.title)) continue;

        const cloned: MediaItem = {
          ...item,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          order: existing.length,
          createdBy: 'agency',
        };
        await updateDoc(doc(db, 'channels', ch.id), {
          items: [...existing, cloned],
        });
        updatedCount++;
      }
      showToast('ok', `Distribuido en ${updatedCount} canales`);
    } catch {
      showToast('err', 'Error al distribuir pauta');
    }
  };

  const handlePairScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = pairCodeInput.trim().toUpperCase();
    if (!cleanCode) return;

    const targetScreen = screens.find((s) => s.pairingCode === cleanCode);
    if (!targetScreen) {
      showToast('err', 'Código no encontrado en red');
      return;
    }

    const assignedClientId = isAgency
      ? pairClientIdInput || (selectedClientFilter !== 'all' ? selectedClientFilter : '')
      : profile?.clientId || '';

    const defaultChannel =
      visibleChannels.find((c) => !assignedClientId || c.clientId === assignedClientId)?.id ||
      visibleChannels[0]?.id ||
      '';

    try {
      await updateDoc(doc(db, 'screens', targetScreen.id), {
        isPaired: true,
        name: pairNameInput.trim() || `TV ${cleanCode}`,
        clientId: assignedClientId,
        channelId: defaultChannel,
        command: 'playing',
        callerEnabled: targetScreen.callerEnabled ?? false,
        callerTheme: targetScreen.callerTheme ?? 'broadcast',
      });
      setPairCodeInput('');
      setPairNameInput('');
      showToast('ok', 'Pantalla vinculada');
    } catch {
      showToast('err', 'Error al vincular pantalla');
    }
  };

  const handleUpdateScreen = async (screenId: string, patch: Partial<Screen>) => {
    try {
      await updateDoc(doc(db, 'screens', screenId), patch);
    } catch {
      showToast('err', 'Error al actualizar dispositivo');
    }
  };

  const handleUnpairScreen = async (screenId: string) => {
    await handleUpdateScreen(screenId, {
      isPaired: false,
      channelId: '',
      callerEnabled: false,
    });
    showToast('ok', 'Pantalla desvinculada');
  };

  const getClientName = (clientId?: string) => {
    if (!clientId) return 'Sin asignar';
    return clients.find((c) => c.id === clientId)?.name || 'Comercio';
  };

  const isScreenOnline = (scr: Screen) => {
    const last = scr.telemetry?.lastSeen;
    if (!last || !nowTs) return false;
    return nowTs - last < 65000;
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0B0C0E] text-zinc-500 flex items-center justify-center text-xs tracking-widest uppercase">
        Iniciando consola...
      </div>
    );
  }

  if (!authUser || !profile) {
    return (
      <div className="min-h-screen bg-[#0B0C0E] text-[#F4F4F5] flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-[#121417] border border-white/[0.08] rounded-2xl p-8 space-y-6"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#D97736]" />
              <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-zinc-400">
                TV-MKT OS
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight">Acceso a Torre de Control</h1>
            <p className="text-xs text-zinc-500">
              Gestión centralizada de pantallas y turnos.
            </p>
          </div>

          <div className="space-y-3">
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="Correo corporativo"
              className="w-full bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition"
            />
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Contraseña"
              className="w-full bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition"
            />
          </div>

          {loginError && <p className="text-xs text-rose-400">{loginError}</p>}

          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full bg-[#F4F4F5] hover:bg-white text-[#0B0C0E] font-semibold py-2.5 rounded-xl text-sm transition"
          >
            {isLoggingIn ? 'Verificando...' : 'Entrar al Panel'}
          </button>
        </form>
      </div>
    );
  }

  const onlineScreensCount = visibleScreens.filter(isScreenOnline).length;
  const agencyLockedCount = visibleChannels.reduce(
    (acc, ch) => acc + (ch.items?.filter((i) => i.createdBy === 'agency').length || 0),
    0
  );
  const currentPreviewItem =
    sortedItems.length > 0 ? sortedItems[previewIndex % sortedItems.length] : null;

  return (
    <div className="min-h-screen bg-[#0B0C0E] text-[#F4F4F5] p-4 md:p-8 antialiased">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Cabecera Ejecutiva */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-2">
          <div>
            <div className="flex items-center gap-2.5 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-white/[0.06] text-zinc-300 uppercase tracking-wider">
                {isAgency ? 'AGENCIA MASTER' : getClientName(profile.clientId)}
              </span>
              <span className="text-zinc-500">{profile.email}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight mt-1.5 text-white">
              Torre de Control
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/player"
              target="_blank"
              rel="noreferrer"
              className="bg-[#14161A] hover:bg-[#1B1E24] border border-white/[0.08] text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium transition flex items-center gap-2"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
              Pantalla TV (/player) ↗
            </a>
            <a
              href="/llamador"
              target="_blank"
              rel="noreferrer"
              className="bg-[#14161A] hover:bg-[#1B1E24] border border-white/[0.08] text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium transition flex items-center gap-2"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#D97736]" />
              Mostrador (/llamador) ↗
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="bg-transparent hover:bg-white/[0.04] border border-white/[0.06] text-zinc-400 hover:text-zinc-200 px-3.5 py-2 rounded-xl text-xs transition"
            >
              Salir
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-medium border ${
              toast.type === 'ok'
                ? 'bg-[#121917] border-teal-500/30 text-teal-200'
                : 'bg-[#1C1214] border-rose-500/30 text-rose-200'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Métricas de Red */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-[#121417] border border-white/[0.06] rounded-2xl p-4">
            <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Comercios
            </p>
            <p className="text-2xl font-semibold mt-1.5 tabular-nums">
              {isAgency ? clients.length : 1}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">Cuentas activas</p>
          </div>

          <div className="bg-[#121417] border border-white/[0.06] rounded-2xl p-4">
            <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Pantallas Online
            </p>
            <p className="text-2xl font-semibold mt-1.5 tabular-nums">
              <span className="text-teal-400">{onlineScreensCount}</span>
              <span className="text-sm font-normal text-zinc-600">
                {' '}
                / {visibleScreens.length}
              </span>
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">Telemetría en vivo</p>
          </div>

          <div className="bg-[#121417] border border-white/[0.06] rounded-2xl p-4">
            <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Canales
            </p>
            <p className="text-2xl font-semibold mt-1.5 tabular-nums">
              {visibleChannels.length}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">Playlists programadas</p>
          </div>

          <div className="bg-[#121417] border border-white/[0.06] rounded-2xl p-4">
            <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              Pautas Agencia
            </p>
            <p className="text-2xl font-semibold mt-1.5 tabular-nums text-[#E58A4E]">
              {agencyLockedCount}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">Espacios fijos en red</p>
          </div>
        </div>

        {/* Navegación por Pestañas */}
        <nav className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] pb-3.5">
          {[
            { id: 'control', label: 'Monitoreo en Vivo' },
            { id: 'editor', label: 'Canales y Pantallas' },
            ...(isAgency ? [{ id: 'clients', label: `Comercios (${clients.length})` }] : []),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as 'control' | 'editor' | 'clients')}
              className={`px-4 py-2 rounded-xl text-xs font-medium transition ${
                activeTab === tab.id
                  ? 'bg-[#F4F4F5] text-[#0B0C0E] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* PESTAÑA 1: MONITOREO EN VIVO */}
        {activeTab === 'control' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-zinc-100">
                Dispositivos Conectados
              </h2>
              {isAgency && (
                <select
                  value={selectedClientFilter}
                  onChange={(e) => setSelectedClientFilter(e.target.value)}
                  className="bg-[#121417] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="all">Todos los comercios ({clients.length})</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {visibleScreens.length === 0 ? (
              <div className="bg-[#121417] border border-white/[0.06] rounded-2xl p-12 text-center text-xs text-zinc-500">
                No hay televisores vinculados aún. Ingresá a{' '}
                <strong className="text-zinc-300">Canales y Pantallas</strong> para asociar tu
                primer dispositivo.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleScreens.map((scr) => {
                  const online = isScreenOnline(scr);
                  return (
                    <div
                      key={scr.id}
                      className="bg-[#121417] border border-white/[0.07] rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                online ? 'bg-teal-400' : 'bg-zinc-600'
                              }`}
                            />
                            <h3 className="font-semibold text-sm text-white">{scr.name}</h3>
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-1">
                            {getClientName(scr.clientId)} ·{' '}
                            <span className="font-mono text-zinc-300">{scr.pairingCode}</span>
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider ${
                            online
                              ? 'bg-teal-500/10 text-teal-300 border border-teal-500/20'
                              : 'bg-white/[0.04] text-zinc-500'
                          }`}
                        >
                          {online ? 'ONLINE' : 'OFFLINE'}
                        </span>
                      </div>

                      <div className="bg-[#0B0C0E] border border-white/[0.05] rounded-xl p-3 text-xs space-y-1">
                        <p className="text-zinc-400 truncate">
                          En aire:{' '}
                          <span className="text-zinc-100 font-medium">
                            {scr.telemetry?.currentItemTitle || 'Sin reporte'}
                          </span>
                        </p>
                        <p className="text-zinc-500 text-[11px]">
                          Canal:{' '}
                          {channels.find((c) => c.id === scr.channelId)?.name || 'Sin canal'} ·
                          Turnos: {scr.callerEnabled ? 'L-Bar Activo' : 'Ocultos'}
                        </p>
                      </div>

                      <div className="flex items-center justify-between bg-[#0B0C0E] border border-white/[0.05] rounded-xl px-3.5 py-2">
                        <span className="text-xs text-zinc-400">Columna de Turnos</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateScreen(scr.id, { callerEnabled: !scr.callerEnabled })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition ${
                            scr.callerEnabled
                              ? 'bg-teal-500/15 border-teal-500/35 text-teal-300'
                              : 'bg-[#15181C] border-white/[0.08] text-zinc-500'
                          }`}
                        >
                          {scr.callerEnabled ? 'ACTIVO' : 'APAGADO'}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(['playing', 'paused', 'blackout'] as ScreenCommand[]).map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => handleUpdateScreen(scr.id, { command: cmd })}
                            className={`py-2 rounded-lg text-[11px] font-medium border transition ${
                              scr.command === cmd
                                ? 'bg-[#F4F4F5] border-[#F4F4F5] text-[#0B0C0E] font-semibold'
                                : 'bg-[#0B0C0E] border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {cmd === 'playing'
                              ? 'Play'
                              : cmd === 'paused'
                              ? 'Pausa'
                              : 'Negro'}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* PESTAÑA 2: CANALES Y PANTALLAS */}
        {activeTab === 'editor' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Columna Izquierda: Programación */}
            <section className="lg:col-span-7 bg-[#121417] border border-white/[0.07] rounded-2xl p-5 space-y-5">
              {isAgency && (
                <div className="flex items-center justify-between bg-[#0B0C0E] border border-white/[0.06] rounded-xl px-4 py-2.5">
                  <span className="text-xs text-zinc-500">Cliente</span>
                  <select
                    value={selectedClientFilter}
                    onChange={(e) => setSelectedClientFilter(e.target.value)}
                    className="bg-[#15181C] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
                  >
                    <option value="all">Todos los comercios</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <form onSubmit={handleCreateChannel} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  placeholder="Nombre del canal (ej. Sala Principal)"
                  className="flex-1 min-w-40 bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                />
                {isAgency && (
                  <select
                    value={newChannelClientId}
                    onChange={(e) => setNewChannelClientId(e.target.value)}
                    className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                  >
                    <option value="">Comercio...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="submit"
                  className="bg-[#1C1F24] hover:bg-[#252930] border border-white/[0.08] text-zinc-200 px-4 py-2 rounded-xl text-xs font-medium transition"
                >
                  + Crear canal
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {visibleChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSelectedChannelId(ch.id);
                      setPreviewIndex(0);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                      ch.id === activeChannel?.id
                        ? 'bg-[#F4F4F5] border-[#F4F4F5] text-[#0B0C0E] font-semibold'
                        : 'bg-[#0B0C0E] border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {ch.name}{' '}
                    <span className="text-[10px] opacity-65">
                      · {getClientName(ch.clientId)}
                    </span>
                  </button>
                ))}
              </div>

              {/* Monitor de Vista Previa */}
              <div className="bg-[#0B0C0E] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500">
                    Monitor de Salida
                  </span>
                  <div className="flex gap-1 bg-[#121417] p-1 rounded-lg border border-white/[0.05]">
                    {(['16:9', '9:16'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() => setPreviewOrientation(ori)}
                        className={`px-2.5 py-1 rounded text-[11px] transition ${
                          previewOrientation === ori
                            ? 'bg-[#22262C] text-white font-medium'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {ori === '16:9' ? '16:9' : '9:16'}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`mx-auto bg-black border border-white/[0.06] rounded-xl overflow-hidden flex items-center justify-center ${
                    previewOrientation === '16:9'
                      ? 'w-full aspect-video'
                      : 'w-52 aspect-9/16'
                  }`}
                >
                  {!currentPreviewItem ? (
                    <p className="text-xs text-zinc-600">Sin señal programada</p>
                  ) : currentPreviewItem.type === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={currentPreviewItem.url}
                      alt={currentPreviewItem.title}
                      className="w-full h-full object-contain"
                    />
                  ) : currentPreviewItem.type === 'video' ? (
                    <video
                      src={currentPreviewItem.url}
                      autoPlay
                      muted
                      loop
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <iframe
                      src={`https://www.youtube.com/embed/${
                        currentPreviewItem.youtubeId || ''
                      }?autoplay=1&mute=1&controls=0`}
                      title={currentPreviewItem.title}
                      className="w-full h-full border-0"
                    />
                  )}
                </div>

                {sortedItems.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>
                      {(previewIndex % sortedItems.length) + 1}/{sortedItems.length} ·{' '}
                      <strong className="text-zinc-200 font-medium">
                        {currentPreviewItem?.title}
                      </strong>
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewPaused((p) => !p)}
                        className="bg-[#121417] border border-white/[0.06] text-zinc-300 px-2.5 py-1 rounded-lg text-[11px]"
                      >
                        {previewPaused ? 'Reanudar' : 'Pausar'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewIndex((prev) => (prev + 1) % sortedItems.length)
                        }
                        className="bg-[#121417] border border-white/[0.06] text-zinc-300 px-2.5 py-1 rounded-lg text-[11px]"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Cargar Pieza */}
              {activeChannel && (
                <form
                  onSubmit={handleAddMedia}
                  className="bg-[#0B0C0E] border border-white/[0.06] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-300">
                      {isAgency
                        ? 'Nueva pauta de Agencia (bloqueada en local)'
                        : 'Nuevo contenido local'}
                    </span>
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/mp4,video/webm"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="bg-[#1C1F24] hover:bg-[#252930] border border-white/[0.1] text-zinc-100 px-3 py-1.5 rounded-lg text-xs font-medium transition"
                      >
                        {uploadProgress !== null
                          ? `Subiendo ${uploadProgress}%`
                          : 'Subir Archivo'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      required
                      value={mediaTitle}
                      onChange={(e) => setMediaTitle(e.target.value)}
                      placeholder="Nombre de la pieza"
                      className="sm:col-span-5 bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                    <select
                      value={mediaType}
                      onChange={(e) => setMediaType(e.target.value as MediaType)}
                      className="sm:col-span-4 bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                    >
                      <option value="image">Imagen</option>
                      <option value="video">Video MP4</option>
                      <option value="youtube">YouTube</option>
                    </select>
                    <input
                      type="number"
                      min={3}
                      max={300}
                      value={mediaDuration}
                      onChange={(e) => setMediaDuration(Number(e.target.value))}
                      className="sm:col-span-3 bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-center text-zinc-200 focus:outline-none"
                    />
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="url"
                      required
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder="URL del archivo o enlace de YouTube"
                      className="flex-1 bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="bg-[#F4F4F5] hover:bg-white text-[#0B0C0E] px-4 py-2 rounded-xl text-xs font-semibold transition"
                    >
                      Agregar
                    </button>
                  </div>
                </form>
              )}

              {/* Lista de Reproducción */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                  Secuencia ({sortedItems.length})
                </h3>
                {sortedItems.length === 0 ? (
                  <p className="text-xs text-zinc-600">La lista está vacía.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {sortedItems.map((item, idx) => {
                      const lockedForClient = !isAgency && item.createdBy === 'agency';
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 bg-[#0B0C0E] border border-white/[0.06] rounded-xl p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-mono uppercase text-zinc-500">
                                {item.type}
                              </span>
                              {item.createdBy === 'agency' && (
                                <span className="px-2 py-0.5 rounded bg-[#D97736]/15 text-[#E58A4E] text-[10px] font-medium">
                                  Agencia
                                </span>
                              )}
                              <span className="font-medium text-zinc-100 truncate">
                                {item.title}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-600 truncate mt-0.5">
                              {item.duration}s · {item.url}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isAgency && item.createdBy === 'agency' && (
                              <button
                                type="button"
                                onClick={() => handleBroadcastAgencyItem(item)}
                                className="bg-[#16191E] hover:bg-[#1E2229] border border-white/[0.08] text-zinc-300 px-2.5 py-1 rounded-lg text-[10px] font-medium"
                              >
                                Replicar en red
                              </button>
                            )}
                            {!lockedForClient && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleMoveItem(idx, -1)}
                                  disabled={idx === 0}
                                  className="px-2 py-1 bg-[#14161A] text-zinc-400 rounded-lg disabled:opacity-25"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveItem(idx, 1)}
                                  disabled={idx === sortedItems.length - 1}
                                  className="px-2 py-1 bg-[#14161A] text-zinc-400 rounded-lg disabled:opacity-25"
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item)}
                                  className="px-2 py-1 bg-[#14161A] hover:text-rose-400 text-zinc-500 rounded-lg"
                                >
                                  ✕
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>

            {/* Columna Derecha: Pantallas, Llamador y Temas Arquitectónicos */}
            <section className="lg:col-span-5 bg-[#121417] border border-white/[0.07] rounded-2xl p-5 space-y-5">
              <h2 className="text-base font-semibold text-white">
                Pantallas ({visibleScreens.length})
              </h2>

              <form
                onSubmit={handlePairScreen}
                className="bg-[#0B0C0E] border border-white/[0.06] rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">
                    Vincular televisor
                  </span>
                  <a
                    href="/player"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-4"
                  >
                    Abrir /player ↗
                  </a>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    required
                    value={pairCodeInput}
                    onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
                    placeholder="CÓDIGO 6 DÍGITOS"
                    className="bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs font-mono uppercase text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={pairNameInput}
                    onChange={(e) => setPairNameInput(e.target.value)}
                    placeholder="Ubicación (ej. Recepción)"
                    className="bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>

                {isAgency && (
                  <select
                    value={pairClientIdInput}
                    onChange={(e) => setPairClientIdInput(e.target.value)}
                    className="w-full bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                  >
                    <option value="">Asignar comercio...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="submit"
                  className="w-full bg-[#F4F4F5] hover:bg-white text-[#0B0C0E] font-semibold py-2.5 rounded-xl text-xs transition"
                >
                  Asociar Pantalla
                </button>
              </form>

              <div className="space-y-3">
                {visibleScreens.map((scr) => {
                  const online = isScreenOnline(scr);
                  const activeTheme = scr.callerTheme || 'broadcast';
                  return (
                    <div
                      key={scr.id}
                      className="bg-[#0B0C0E] border border-white/[0.06] rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                online ? 'bg-teal-400' : 'bg-zinc-600'
                              }`}
                            />
                            <h3 className="font-semibold text-sm text-zinc-100">{scr.name}</h3>
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-0.5 font-mono">
                            {scr.pairingCode}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleUnpairScreen(scr.id)}
                          className="text-[11px] text-zinc-600 hover:text-rose-400 transition"
                        >
                          Desvincular
                        </button>
                      </div>

                      {isAgency && (
                        <select
                          value={scr.clientId || ''}
                          onChange={(e) =>
                            handleUpdateScreen(scr.id, { clientId: e.target.value })
                          }
                          className="w-full bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                        >
                          <option value="">Sin comercio</option>
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={scr.channelId || ''}
                          onChange={(e) =>
                            handleUpdateScreen(scr.id, { channelId: e.target.value })
                          }
                          className="bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                        >
                          <option value="">Sin canal</option>
                          {channels
                            .filter((c) => !scr.clientId || c.clientId === scr.clientId)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>

                        <select
                          value={scr.rotation || 0}
                          onChange={(e) =>
                            handleUpdateScreen(scr.id, {
                              rotation: Number(e.target.value) as ScreenRotation,
                            })
                          }
                          className="bg-[#121417] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300 focus:outline-none"
                        >
                          <option value={0}>0° Horizontal</option>
                          <option value={90}>90° Vertical</option>
                          <option value={180}>180° Invertido</option>
                          <option value={270}>270° Vertical</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(['playing', 'paused', 'blackout'] as ScreenCommand[]).map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => handleUpdateScreen(scr.id, { command: cmd })}
                            className={`py-2 rounded-lg text-[11px] font-medium border transition ${
                              scr.command === cmd
                                ? 'bg-[#F4F4F5] border-[#F4F4F5] text-[#0B0C0E] font-semibold'
                                : 'bg-[#121417] border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {cmd === 'playing'
                              ? 'Play'
                              : cmd === 'paused'
                              ? 'Pausa'
                              : 'Negro'}
                          </button>
                        ))}
                      </div>

                      {/* Llamador y Paleta Arquitectónica */}
                      <div className="pt-2.5 border-t border-white/[0.06] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-zinc-300">
                            Pantalla Dividida (Turnos)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScreen(scr.id, {
                                callerEnabled: !scr.callerEnabled,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition ${
                              scr.callerEnabled
                                ? 'bg-teal-500/15 border-teal-500/35 text-teal-300'
                                : 'bg-[#121417] border-white/[0.08] text-zinc-500'
                            }`}
                          >
                            {scr.callerEnabled ? 'ACTIVO' : 'APAGADO'}
                          </button>
                        </div>

                        <div className="bg-[#121417] border border-white/[0.05] rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                              Paleta de Señalética
                            </span>
                            <span className="text-[10px] text-zinc-400">
                              {CALLER_THEMES[activeTheme].label}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            {Object.values(CALLER_THEMES).map((t) => {
                              const selected = activeTheme === t.id;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateScreen(scr.id, { callerTheme: t.id })
                                  }
                                  className={`p-2 rounded-lg border text-left transition flex flex-col gap-1.5 ${
                                    selected
                                      ? 'bg-[#1A1D22] border-zinc-400 text-white'
                                      : 'bg-[#0B0C0E] border-white/[0.06] text-zinc-500 hover:border-white/[0.15]'
                                  }`}
                                >
                                  <div className="flex items-center gap-1">
                                    {t.swatches.map((hex) => (
                                      <span
                                        key={hex}
                                        className="w-2.5 h-2.5 rounded-full border border-white/15"
                                        style={{ backgroundColor: hex }}
                                      />
                                    ))}
                                  </div>
                                  <span className="text-[10px] font-medium leading-tight truncate">
                                    {t.label.split(' ')[0]}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* PESTAÑA 3: COMERCIOS */}
        {activeTab === 'clients' && isAgency && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateClient}
              className="lg:col-span-5 bg-[#121417] border border-white/[0.07] rounded-2xl p-5 space-y-4 h-fit"
            >
              <h2 className="text-base font-semibold">Nuevo Comercio</h2>
              <p className="text-xs text-zinc-500">
                Creá la cuenta del cliente para asignar pantallas y pautas.
              </p>

              <input
                type="text"
                required
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Nombre comercial"
                className="w-full bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />

              <input
                type="email"
                value={newClientEmail}
                onChange={(e) => setNewClientEmail(e.target.value)}
                placeholder="Correo del encargado (opcional)"
                className="w-full bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
              />

              <button
                type="submit"
                className="w-full bg-[#F4F4F5] hover:bg-white text-[#0B0C0E] font-semibold py-2.5 rounded-xl text-xs transition"
              >
                Registrar Comercio
              </button>
            </form>

            <div className="lg:col-span-7 bg-[#121417] border border-white/[0.07] rounded-2xl p-5 space-y-3">
              <h2 className="text-base font-semibold">
                Comercios Activos ({clients.length})
              </h2>
              {clients.length === 0 ? (
                <p className="text-xs text-zinc-500">Sin comercios registrados.</p>
              ) : (
                <ul className="space-y-2">
                  {clients.map((cl) => {
                    const countScreens = screens.filter(
                      (s) => s.isPaired && s.clientId === cl.id
                    ).length;
                    return (
                      <li
                        key={cl.id}
                        className="flex items-center justify-between bg-[#0B0C0E] border border-white/[0.06] rounded-xl p-4 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-sm text-zinc-100">{cl.name}</p>
                          <p className="text-zinc-500 mt-0.5">
                            {cl.email || 'Sin correo'} · {countScreens} pantallas
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDoc(doc(db, 'clients', cl.id));
                            showToast('ok', 'Comercio eliminado');
                          }}
                          className="text-zinc-600 hover:text-rose-400 text-xs transition"
                        >
                          Eliminar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}