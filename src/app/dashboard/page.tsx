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
  // Autenticación y perfil de rol
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);

  // Datos principales
  const [clients, setClients] = useState<ClientAccount[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [screens, setScreens] = useState<Screen[]>([]);
  const [activeTab, setActiveTab] = useState<'control' | 'editor' | 'clients'>('control');
  const [selectedClientFilter, setSelectedClientFilter] = useState<string>('all');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');

  // Reloj para telemetría en vivo
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  // Alta de comercio (Agencia)
  const [newClientName, setNewClientName] = useState<string>('');
  const [newClientEmail, setNewClientEmail] = useState<string>('');

  // Alta de canal
  const [newChannelName, setNewChannelName] = useState<string>('');
  const [newChannelClientId, setNewChannelClientId] = useState<string>('');

  // Alta de anuncio / pauta
  const [mediaTitle, setMediaTitle] = useState<string>('');
  const [mediaType, setMediaType] = useState<MediaType>('image');
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [mediaDuration, setMediaDuration] = useState<number>(10);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Vinculación de pantalla
  const [pairCodeInput, setPairCodeInput] = useState<string>('');
  const [pairNameInput, setPairNameInput] = useState<string>('');
  const [pairClientIdInput, setPairClientIdInput] = useState<string>('');

  // Simulador / Vista previa
  const [previewOrientation, setPreviewOrientation] = useState<'16:9' | '9:16'>('16:9');
  const [previewIndex, setPreviewIndex] = useState<number>(0);
  const [previewPaused, setPreviewPaused] = useState<boolean>(false);

  // Notificaciones
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    const interval = setInterval(() => setNowTs(Date.now()), 5000);
    return () => clearInterval(interval);
  }, []);

  // Escuchar sesión de Firebase Auth y resolver rol (Agencia vs Comercio)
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
          // Primer usuario administrador entra como Agencia Master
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

  // Suscripción en tiempo real a Comercios, Canales y Pantallas
  useEffect(() => {
    if (!authUser || !profile) return;

    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as Omit<ClientAccount, 'id'>),
        id: d.id,
      }));
      setClients(list);
    });

    const unsubChannels = onSnapshot(collection(db, 'channels'), (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as Omit<Channel, 'id'>),
        id: d.id,
      }));
      setChannels(list);
    });

    const unsubScreens = onSnapshot(collection(db, 'screens'), (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as Omit<Screen, 'id'>),
        id: d.id,
      }));
      setScreens(list);
    });

    return () => {
      unsubClients();
      unsubChannels();
      unsubScreens();
    };
  }, [authUser, profile]);

  const isAgency = profile?.role === 'agency';

  // Filtrado por rol o comercio seleccionado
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

  // Seleccionar primer canal automáticamente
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

  // Avance automático del simulador de vista previa
  useEffect(() => {
    if (previewPaused || sortedItems.length <= 1) return;
    const current = sortedItems[previewIndex % sortedItems.length];
    const ms = Math.max(3, Number(current?.duration) || 8) * 1000;
    const timer = setTimeout(() => {
      setPreviewIndex((prev) => (prev + 1) % sortedItems.length);
    }, ms);
    return () => clearTimeout(timer);
  }, [previewPaused, sortedItems, previewIndex]);

  // Login / Logout
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
    } catch {
      setLoginError('Correo o contraseña incorrectos.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // Crear Comercio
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
      showToast('ok', 'Comercio creado correctamente');
    } catch {
      showToast('err', 'Error al crear el comercio');
    }
  };

  // Crear Canal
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
      showToast('err', 'No se pudo crear el canal');
    }
  };

  // Subir archivo a Firebase Storage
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
        showToast('err', 'Error al subir el archivo');
      },
      async () => {
        const downloadUrl = await getDownloadURL(task.snapshot.ref);
        setMediaUrl(downloadUrl);
        setUploadProgress(null);
        showToast('ok', 'Archivo subido y listo para agregar');
      }
    );
  };

  // Agregar anuncio al canal activo
  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel || !mediaTitle.trim() || !mediaUrl.trim()) return;

    let ytId: string | undefined;
    if (mediaType === 'youtube') {
      const extracted = extractYoutubeId(mediaUrl.trim());
      if (!extracted) {
        showToast('err', 'Enlace de YouTube inválido');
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
      showToast('ok', 'Contenido agregado al canal');
    } catch {
      showToast('err', 'Error al guardar el contenido');
    }
  };

  // Reordenar o eliminar ítem del canal
  const handleMoveItem = async (index: number, direction: -1 | 1) => {
    if (!activeChannel) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedItems.length) return;

    const item = sortedItems[index];
    if (!isAgency && item.createdBy === 'agency') {
      showToast('err', 'Las pautas de Agencia están bloqueadas');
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
      showToast('err', 'No podés borrar una pauta de Agencia');
      return;
    }

    const filtered = sortedItems
      .filter((it) => it.id !== item.id)
      .map((it, idx) => ({ ...it, order: idx }));

    await updateDoc(doc(db, 'channels', activeChannel.id), { items: filtered });
    showToast('ok', 'Contenido eliminado');
  };

  // Replicar pauta de Agencia en todos los canales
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
      showToast('ok', `Pauta replicada en ${updatedCount} canales adicionales`);
    } catch {
      showToast('err', 'Error al replicar la pauta');
    }
  };

  // Vincular Televisor por código de 6 dígitos
  const handlePairScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = pairCodeInput.trim().toUpperCase();
    if (!cleanCode) return;

    const targetScreen = screens.find((s) => s.pairingCode === cleanCode);
    if (!targetScreen) {
      showToast('err', 'Código no encontrado. Verificá la pantalla del TV');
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
        callerTheme: targetScreen.callerTheme ?? 'clinical',
      });
      setPairCodeInput('');
      setPairNameInput('');
      showToast('ok', 'Televisor vinculado con éxito');
    } catch {
      showToast('err', 'Error al vincular la pantalla');
    }
  };

  // Actualizar propiedades de una pantalla
  const handleUpdateScreen = async (screenId: string, patch: Partial<Screen>) => {
    try {
      await updateDoc(doc(db, 'screens', screenId), patch);
    } catch {
      showToast('err', 'No se pudo actualizar el televisor');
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
    if (!last) return false;
    return nowTs - last < 65000;
  };

  // Pantalla de carga inicial
  if (authLoading) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-400 flex items-center justify-center">
        Cargando Torre de Control...
      </div>
    );
  }

  // Pantalla de Login
  if (!authUser || !profile) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-2xl p-8 shadow-2xl space-y-5"
        >
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400 text-xs font-semibold mb-2">
              TV-MKT · Acceso Corporativo
            </span>
            <h1 className="text-2xl font-bold">Torre de Control Digital</h1>
            <p className="text-sm text-neutral-400 mt-1">
              Ingresá con tu cuenta de Agencia o Comercio.
            </p>
          </div>

          <div className="space-y-3">
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="Correo electrónico"
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500"
            />
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Contraseña"
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>

          {loginError && <p className="text-xs text-red-400">{loginError}</p>}

          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition"
          >
            {isLoggingIn ? 'Ingresando...' : 'Iniciar Sesión'}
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
    <div className="min-h-screen bg-neutral-950 text-white p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Cabecera Superior */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-indigo-400">
                {isAgency ? 'MODO AGENCIA (MASTER)' : `COMERCIO: ${getClientName(profile.clientId)}`}
              </span>
              <span className="text-neutral-500">{profile.email}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold mt-0.5">Torre de Control Digital</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/player"
              target="_blank"
              rel="noreferrer"
              className="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 px-3.5 py-2 rounded-xl text-xs font-semibold transition"
            >
              Simular TV (/player) ↗
            </a>
            <a
              href="/llamador"
              target="_blank"
              rel="noreferrer"
              className="bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 px-3.5 py-2 rounded-xl text-xs font-semibold transition"
            >
              Llamador (/llamador) ↗
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 px-3.5 py-2 rounded-xl text-xs transition"
            >
              Cerrar Sesión
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`px-4 py-3 rounded-xl text-xs md:text-sm font-medium border ${
              toast.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Tarjetas KPI */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-4">
            <p className="text-xs text-neutral-400">Comercios Activos</p>
            <p className="text-2xl font-bold mt-1">{isAgency ? clients.length : 1}</p>
            <p className="text-[11px] text-neutral-500 mt-1">Cuentas de clientes</p>
          </div>
          <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-4">
            <p className="text-xs text-neutral-400">Pantallas Conectadas</p>
            <p className="text-2xl font-bold mt-1 text-emerald-400">
              {onlineScreensCount}{' '}
              <span className="text-sm font-normal text-neutral-500">
                / {visibleScreens.length} totales
              </span>
            </p>
            <p className="text-[11px] text-neutral-500 mt-1">Monitoreo en tiempo real</p>
          </div>
          <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-4">
            <p className="text-xs text-neutral-400">Canales en Red</p>
            <p className="text-2xl font-bold mt-1">{visibleChannels.length}</p>
            <p className="text-[11px] text-neutral-500 mt-1">Listas de reproducción</p>
          </div>
          <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-4">
            <p className="text-xs text-neutral-400">Pautas Agencia Activas</p>
            <p className="text-2xl font-bold mt-1 text-indigo-400">{agencyLockedCount}</p>
            <p className="text-[11px] text-neutral-500 mt-1">Espacios bloqueados</p>
          </div>
        </div>

        {/* Pestañas de Navegación */}
        <nav className="flex flex-wrap items-center gap-2 border-b border-neutral-800 pb-4">
          <button
            type="button"
            onClick={() => setActiveTab('control')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
              activeTab === 'control'
                ? 'bg-indigo-600 text-white'
                : 'bg-neutral-900 text-neutral-400 hover:text-white'
            }`}
          >
            📡 Torre de Control (En Vivo)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('editor')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
              activeTab === 'editor'
                ? 'bg-indigo-600 text-white'
                : 'bg-neutral-900 text-neutral-400 hover:text-white'
            }`}
          >
            🎬 Editor de Canales y Pantallas
          </button>
          {isAgency && (
            <button
              type="button"
              onClick={() => setActiveTab('clients')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
                activeTab === 'clients'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-neutral-900 text-neutral-400 hover:text-white'
              }`}
            >
              🏪 Comercios ({clients.length})
            </button>
          )}
        </nav>

        {/* PESTAÑA 1: TORRE DE CONTROL EN VIVO */}
        {activeTab === 'control' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Estado en Vivo de Televisores</h2>
              {isAgency && (
                <select
                  value={selectedClientFilter}
                  onChange={(e) => setSelectedClientFilter(e.target.value)}
                  className="bg-neutral-900 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs"
                >
                  <option value="all">Todos los comercios ({clients.length})</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      Comercio: {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {visibleScreens.length === 0 ? (
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-10 text-center text-sm text-neutral-400">
                No hay pantallas vinculadas todavía. Andá a{' '}
                <strong>Editor de Canales y Pantallas</strong> para vincular tu primer TV.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleScreens.map((scr) => {
                  const online = isScreenOnline(scr);
                  return (
                    <div
                      key={scr.id}
                      className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${
                                online ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-600'
                              }`}
                            />
                            <h3 className="font-bold text-base">{scr.name}</h3>
                          </div>
                          <p className="text-xs text-neutral-400 mt-1">
                            {getClientName(scr.clientId)} · Código:{' '}
                            <span className="font-mono text-neutral-200">{scr.pairingCode}</span>
                          </p>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            online
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-neutral-800 text-neutral-400'
                          }`}
                        >
                          {online ? 'EN LÍNEA' : 'SIN SEÑAL'}
                        </span>
                      </div>

                      <div className="bg-neutral-950 border border-neutral-800/80 rounded-xl p-3 text-xs space-y-1">
                        <p className="text-neutral-400">
                          Emitiendo ahora:{' '}
                          <span className="text-white font-medium">
                            {scr.telemetry?.currentItemTitle || 'Esperando reporte...'}
                          </span>
                        </p>
                        <p className="text-neutral-500 text-[11px]">
                          Canal:{' '}
                          {channels.find((c) => c.id === scr.channelId)?.name || 'Sin canal'} ·
                          Turnos: {scr.callerEnabled ? 'Activos (L-Bar)' : 'Ocultos'}
                        </p>
                      </div>

                      {/* Botón rápido de Modo Llamador */}
                      <div className="flex items-center justify-between bg-neutral-950/70 border border-neutral-800 rounded-xl px-3 py-2">
                        <span className="text-xs text-neutral-300">Columna de Turnos</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateScreen(scr.id, { callerEnabled: !scr.callerEnabled })
                          }
                          className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                            scr.callerEnabled
                              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                              : 'bg-neutral-900 border-neutral-700 text-neutral-400'
                          }`}
                        >
                          {scr.callerEnabled ? '🔔 ON' : '🔕 OFF'}
                        </button>
                      </div>

                      {/* Controles Remotos */}
                      <div className="grid grid-cols-3 gap-2">
                        {(['playing', 'paused', 'blackout'] as ScreenCommand[]).map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => handleUpdateScreen(scr.id, { command: cmd })}
                            className={`py-2 rounded-lg text-xs font-semibold border transition ${
                              scr.command === cmd
                                ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {cmd === 'playing'
                              ? '▶ Play'
                              : cmd === 'paused'
                              ? '⏸ Pausa'
                              : '⏹ Apagar'}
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

        {/* PESTAÑA 2: EDITOR DE CANALES Y PANTALLAS */}
        {activeTab === 'editor' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Columna Izquierda: Canales, Vista Previa y Playlist */}
            <section className="lg:col-span-7 bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-5">
              {isAgency && (
                <div className="flex items-center justify-between bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-2.5">
                  <span className="text-xs text-neutral-400">Filtrar canales por cliente</span>
                  <select
                    value={selectedClientFilter}
                    onChange={(e) => setSelectedClientFilter(e.target.value)}
                    className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-1.5 text-xs"
                  >
                    <option value="all">Todos los comercios</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        Comercio: {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Crear Canal */}
              <form onSubmit={handleCreateChannel} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  placeholder="Nuevo canal (ej. Promos)"
                  className="flex-1 min-w-[160px] bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs"
                />
                {isAgency && (
                  <select
                    value={newChannelClientId}
                    onChange={(e) => setNewChannelClientId(e.target.value)}
                    className="bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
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
                  className="bg-neutral-800 hover:bg-neutral-700 px-4 py-2 rounded-xl text-xs font-semibold transition"
                >
                  + Crear
                </button>
              </form>

              {/* Selector de Canales */}
              <div className="flex flex-wrap gap-2">
                {visibleChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSelectedChannelId(ch.id);
                      setPreviewIndex(0);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      ch.id === activeChannel?.id
                        ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {ch.name}{' '}
                    <span className="text-[10px] opacity-70">
                      ({getClientName(ch.clientId)})
                    </span>
                  </button>
                ))}
              </div>

              {/* Vista Previa del Loop */}
              <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                    Vista Previa del Loop
                  </span>
                  <div className="flex gap-1.5">
                    {(['16:9', '9:16'] as const).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        onClick={() => setPreviewOrientation(ori)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] ${
                          previewOrientation === ori
                            ? 'bg-neutral-800 text-white font-semibold'
                            : 'text-neutral-500'
                        }`}
                      >
                        {ori === '16:9' ? 'Horizontal 16:9' : 'Vertical 9:16'}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`mx-auto bg-black border border-neutral-800 rounded-xl overflow-hidden flex items-center justify-center ${
                    previewOrientation === '16:9'
                      ? 'w-full aspect-video'
                      : 'w-56 aspect-[9/16]'
                  }`}
                >
                  {!currentPreviewItem ? (
                    <p className="text-xs text-neutral-500">Canal sin contenidos</p>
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
                  <div className="flex items-center justify-between text-xs text-neutral-400">
                    <span>
                      Spot {(previewIndex % sortedItems.length) + 1}/{sortedItems.length}:{' '}
                      <strong className="text-white">{currentPreviewItem?.title}</strong>
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewPaused((p) => !p)}
                        className="bg-neutral-900 border border-neutral-800 px-2.5 py-1 rounded-lg"
                      >
                        {previewPaused ? '▶ Reanudar' : '⏸ Pausar'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewIndex((prev) => (prev + 1) % sortedItems.length)
                        }
                        className="bg-neutral-900 border border-neutral-800 px-2.5 py-1 rounded-lg"
                      >
                        Siguiente ⏭
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Formulario Agregar Contenido */}
              {activeChannel && (
                <form
                  onSubmit={handleAddMedia}
                  className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-300">
                      {isAgency
                        ? 'Agregar pauta de Agencia (se bloqueará para el comercio)'
                        : 'Agregar anuncio propio'}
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
                        className="bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition"
                      >
                        {uploadProgress !== null
                          ? `Subiendo ${uploadProgress}%...`
                          : 'Elegir Archivo (Imagen / MP4)'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      required
                      value={mediaTitle}
                      onChange={(e) => setMediaTitle(e.target.value)}
                      placeholder="Título del anuncio"
                      className="sm:col-span-5 bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                    />
                    <select
                      value={mediaType}
                      onChange={(e) => setMediaType(e.target.value as MediaType)}
                      className="sm:col-span-4 bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                    >
                      <option value="image">Imagen (URL / Subida)</option>
                      <option value="video">Video MP4 (URL / Subida)</option>
                      <option value="youtube">Video YouTube</option>
                    </select>
                    <input
                      type="number"
                      min={3}
                      max={300}
                      value={mediaDuration}
                      onChange={(e) => setMediaDuration(Number(e.target.value))}
                      className="sm:col-span-3 bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs text-center"
                    />
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="url"
                      required
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder="URL directa del archivo o enlace de YouTube"
                      className="flex-1 bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="bg-neutral-800 hover:bg-neutral-700 px-4 py-2 rounded-xl text-xs font-semibold transition"
                    >
                      Agregar
                    </button>
                  </div>
                </form>
              )}

              {/* Lista de Reproducción */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-neutral-400">
                  Lista de reproducción ({sortedItems.length})
                </h3>
                {sortedItems.length === 0 ? (
                  <p className="text-xs text-neutral-500">
                    Agregá imágenes, videos MP4 o enlaces de YouTube arriba.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {sortedItems.map((item, idx) => {
                      const lockedForClient = !isAgency && item.createdBy === 'agency';
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 bg-neutral-950 border border-neutral-800 rounded-xl p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold uppercase text-neutral-400">
                                {item.type}
                              </span>
                              {item.createdBy === 'agency' && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-semibold">
                                  🔒 Pauta Agencia
                                </span>
                              )}
                              <span className="font-bold text-white truncate">{item.title}</span>
                            </div>
                            <p className="text-[11px] text-neutral-500 truncate mt-0.5">
                              {item.duration}s · {item.url}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isAgency && item.createdBy === 'agency' && (
                              <button
                                type="button"
                                onClick={() => handleBroadcastAgencyItem(item)}
                                className="bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                              >
                                📡 Todos los locales
                              </button>
                            )}
                            {!lockedForClient && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleMoveItem(idx, -1)}
                                  disabled={idx === 0}
                                  className="px-2 py-1 bg-neutral-900 rounded-lg disabled:opacity-30"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveItem(idx, 1)}
                                  disabled={idx === sortedItems.length - 1}
                                  className="px-2 py-1 bg-neutral-900 rounded-lg disabled:opacity-30"
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item)}
                                  className="px-2 py-1 bg-red-950/60 text-red-300 rounded-lg"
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

            {/* Columna Derecha: Vincular Pantallas, Modo Llamador y Selector de Temas */}
            <section className="lg:col-span-5 bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-5">
              <h2 className="text-lg font-bold">Pantallas ({visibleScreens.length})</h2>

              {/* Vincular nueva pantalla */}
              <form
                onSubmit={handlePairScreen}
                className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-300">
                    Vincular nueva pantalla
                  </span>
                  <a
                    href="/player"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-emerald-400 hover:underline"
                  >
                    Obtener código en /player ↗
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
                    className="bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs font-mono uppercase"
                  />
                  <input
                    type="text"
                    value={pairNameInput}
                    onChange={(e) => setPairNameInput(e.target.value)}
                    placeholder="Nombre (ej. Sala Espera)"
                    className="bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                  />
                </div>

                {isAgency && (
                  <select
                    value={pairClientIdInput}
                    onChange={(e) => setPairClientIdInput(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                  >
                    <option value="">Asignar a comercio...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="submit"
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-xl text-xs transition"
                >
                  Vincular Pantalla
                </button>
              </form>

              {/* Listado de Pantallas con Control de Turnos y Temas */}
              <div className="space-y-3">
                {visibleScreens.map((scr) => {
                  const online = isScreenOnline(scr);
                  const activeTheme = scr.callerTheme || 'clinical';
                  return (
                    <div
                      key={scr.id}
                      className="bg-neutral-950 border border-neutral-800 rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                online ? 'bg-emerald-400' : 'bg-neutral-600'
                              }`}
                            />
                            <h3 className="font-bold text-sm">{scr.name}</h3>
                          </div>
                          <p className="text-[11px] text-neutral-400 mt-0.5">
                            Código: <span className="font-mono">{scr.pairingCode}</span>
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleUnpairScreen(scr.id)}
                          className="text-[11px] text-neutral-500 hover:text-red-400"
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
                          className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                        >
                          <option value="">Sin comercio asignado</option>
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              Comercio: {c.name}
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
                          className="bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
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
                          className="bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs"
                        >
                          <option value={0}>Horizontal (0°)</option>
                          <option value={90}>Vertical (90°)</option>
                          <option value={180}>Invertido (180°)</option>
                          <option value={270}>Vertical (270°)</option>
                        </select>
                      </div>

                      {/* Play / Pausa / Apagar */}
                      <div className="grid grid-cols-3 gap-2">
                        {(['playing', 'paused', 'blackout'] as ScreenCommand[]).map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => handleUpdateScreen(scr.id, { command: cmd })}
                            className={`py-2 rounded-lg text-xs font-semibold border transition ${
                              scr.command === cmd
                                ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {cmd === 'playing'
                              ? '▶ Play'
                              : cmd === 'paused'
                              ? '⏸ Pausa'
                              : '⏹ Apagar'}
                          </button>
                        ))}
                      </div>

                      {/* Interruptor Modo Llamador y Selector de Tema Visual */}
                      <div className="pt-2.5 border-t border-neutral-800/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-neutral-300 font-medium">
                            Modo Llamador (Pantalla Dividida)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScreen(scr.id, {
                                callerEnabled: !scr.callerEnabled,
                              })
                            }
                            className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                              scr.callerEnabled
                                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {scr.callerEnabled ? '🔔 ON' : '🔕 OFF'}
                          </button>
                        </div>

                        <div className="bg-neutral-900/70 border border-neutral-800 rounded-xl p-2 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-medium text-neutral-400">
                              Estilo visual de Turnos y Mostrador
                            </span>
                            <span className="text-[10px] text-neutral-500">
                              {CALLER_THEMES[activeTheme].label.split('&')[0].trim()}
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
                                  className={`p-1.5 rounded-lg border text-left transition flex flex-col gap-1 ${
                                    selected
                                      ? 'bg-neutral-800 border-indigo-500 text-white'
                                      : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:border-neutral-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-1">
                                    {t.swatches.map((hex) => (
                                      <span
                                        key={hex}
                                        className="w-2.5 h-2.5 rounded-full border border-white/20"
                                        style={{ backgroundColor: hex }}
                                      />
                                    ))}
                                  </div>
                                  <span className="text-[10px] font-semibold leading-tight truncate">
                                    {t.label.split('&')[0].trim()}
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

        {/* PESTAÑA 3: GESTIÓN DE COMERCIOS (AGENCIA) */}
        {activeTab === 'clients' && isAgency && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateClient}
              className="lg:col-span-5 bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-4 h-fit"
            >
              <h2 className="text-lg font-bold">Registrar Nuevo Comercio</h2>
              <p className="text-xs text-neutral-400">
                Creá la cuenta del cliente para asignarle canales, pautas de Agencia y
                pantallas.
              </p>

              <input
                type="text"
                required
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Nombre del local (ej. Farmacia Central)"
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs"
              />

              <input
                type="email"
                value={newClientEmail}
                onChange={(e) => setNewClientEmail(e.target.value)}
                placeholder="Correo del encargado (opcional)"
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs"
              />

              <button
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl text-xs transition"
              >
                + Crear Comercio
              </button>
            </form>

            <div className="lg:col-span-7 bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-3">
              <h2 className="text-lg font-bold">Comercios Registrados ({clients.length})</h2>
              {clients.length === 0 ? (
                <p className="text-xs text-neutral-400">Todavía no hay comercios cargados.</p>
              ) : (
                <ul className="space-y-2.5">
                  {clients.map((cl) => {
                    const countScreens = screens.filter(
                      (s) => s.isPaired && s.clientId === cl.id
                    ).length;
                    return (
                      <li
                        key={cl.id}
                        className="flex items-center justify-between bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-xs"
                      >
                        <div>
                          <p className="font-bold text-sm text-white">{cl.name}</p>
                          <p className="text-neutral-400 mt-0.5">
                            {cl.email || 'Sin correo'} · {countScreens} pantallas vinculadas
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDoc(doc(db, 'clients', cl.id));
                            showToast('ok', 'Comercio eliminado');
                          }}
                          className="text-neutral-500 hover:text-red-400 text-xs"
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