import React, { useEffect, useRef, useState } from 'react';
import { detectInitialLang, saveLang, t } from './i18n/translations.js';
import { getLocalIsoDate } from './core/utils.js';
import { buildRoomHash, generateRoomCredentials, parseRoomHash } from './sync/crypto.js';
import {
  clearEncryptedIndexSession,
  clearRoomSyncMeta,
  cloneModelIntoNewDoc,
  deleteLocalRoomDatabase,
  getRememberedIdentity,
  importModelIntoDoc,
  initializeActivityMeta,
  loadActivityIndex,
  readModelFromDoc,
  removeFromActivityIndex,
  seedDemoActivity,
  setActivityHidden,
  setEncryptedIndexSession,
  setRememberedIdentity,
  upsertActivityIndex,
} from './sync/docModel.js';
import {
  disablePinLock,
  hasPinLockEnabled,
  loadPinConfig,
  loadPrivacyMaskPref,
  resetPinAndWipeLocalDevice,
  savePrivacyMaskPref,
  setupPinLock,
  verifyPinAndUnlock,
} from './sync/devicePrivacy.js';
import { RoomSyncManager } from './sync/syncManager.js';
import Lobby from './components/Lobby.jsx';
import ActivityRoom from './components/ActivityRoom.jsx';
import { PinLockScreen, PinSettingsModal } from './components/PinLockModal.jsx';
import SecurityGuideModal from './components/SecurityGuideModal.jsx';

export default function App() {
  const [lang, setLang] = useState(() => detectInitialLang());
  const [pinConfig, setPinConfig] = useState(() => loadPinConfig());
  const [pinEnabled, setPinEnabled] = useState(() => hasPinLockEnabled());
  const [pinUnlocked, setPinUnlocked] = useState(() => !hasPinLockEnabled());
  const [pinSettingsOpen, setPinSettingsOpen] = useState(false);
  const [securityGuideOpen, setSecurityGuideOpen] = useState(false);
  const [privacyMask, setPrivacyMask] = useState(() => loadPrivacyMaskPref());
  const [ephemeralRoomId, setEphemeralRoomId] = useState('');
  const [savedActivities, setSavedActivities] = useState(() => loadActivityIndex());
  const [activeRoom, setActiveRoom] = useState(() => parseRoomHash(window.location.hash));
  const [roomModel, setRoomModel] = useState(null);
  const [syncStatus, setSyncStatus] = useState({
    connectedRelays: 0,
    totalRelays: 4,
    phase: 'connecting',
    lastSyncedAt: null,
    pendingSync: false,
    indexedDbReady: true,
    browserOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    relayDetails: [],
  });
  const [identityId, setIdentityId] = useState('');
  const [roomReady, setRoomReady] = useState(false);
  const [rotatedRoomId, setRotatedRoomId] = useState('');
  const managerRef = useRef(null);
  const pendingSeedRef = useRef(null);
  const hiddenAtRef = useRef(0);
  const isLocked = pinEnabled && !pinUnlocked;

  const handleLangChange = (nextLang) => {
    setLang(nextLang);
    saveLang(nextLang);
    document.documentElement.lang = nextLang;
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseRoomHash(window.location.hash);
      setActiveRoom(parsed);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleLockNow = () => {
    clearEncryptedIndexSession();
    if (managerRef.current) {
      managerRef.current.destroy();
      managerRef.current = null;
    }
    setRoomModel(null);
    setRoomReady(false);
    setSavedActivities([]);
    setPinSettingsOpen(false);
    setPinUnlocked(false);
  };

  // Auto-lock when returning from background after configured timeout
  useEffect(() => {
    if (!pinEnabled || !pinUnlocked || typeof document === 'undefined') return undefined;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible' && hiddenAtRef.current > 0) {
        const elapsed = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = 0;
        const limitMs = Math.max(0, Number(pinConfig?.autoLockMinutes ?? 5)) * 60000;
        if (elapsed >= limitMs) {
          handleLockNow();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pinEnabled, pinUnlocked, pinConfig?.autoLockMinutes]);

  useEffect(() => {
    if (isLocked || !activeRoom) {
      if (managerRef.current) {
        managerRef.current.destroy();
        managerRef.current = null;
      }
      setRoomModel(null);
      setRoomReady(false);
      if (!isLocked) {
        setSavedActivities(loadActivityIndex());
      }
      return undefined;
    }

    const { roomId, secretKey, snapshotParam } = activeRoom;
    const isRoomEphemeral = ephemeralRoomId === roomId;
    setRoomReady(false);
    setIdentityId(isRoomEphemeral ? '' : getRememberedIdentity(roomId));

    const manager = new RoomSyncManager({
      roomId,
      secretKey,
      snapshotParam,
      onStateChange: (nextModel) => {
        setRoomModel(nextModel);
        if (nextModel.activity?.name && !nextModel.activity?.revokedAt && !isRoomEphemeral) {
          upsertActivityIndex({
            roomId,
            secretKey,
            name: nextModel.activity.name,
            date: nextModel.activity.date,
            baseCurrency: nextModel.activity.baseCurrency,
            peopleCount: nextModel.people.length,
            expenseCount: nextModel.expenses.length,
          });
        }
      },
      onSyncStatusChange: (status) => {
        setSyncStatus(status);
      },
    });

    managerRef.current = manager;
    let cancelled = false;

    manager.init().then(() => {
      if (cancelled) return;
      if (snapshotParam) {
        const cleanHash = buildRoomHash(roomId, secretKey);
        window.history.replaceState(null, '', cleanHash);
      }

      const seedFn = pendingSeedRef.current;
      if (seedFn && seedFn.roomId === roomId) {
        pendingSeedRef.current = null;
        seedFn.run(manager.doc);
        const seededModel = readModelFromDoc(manager.doc);
        if (seedFn.myName) {
          const me = seededModel.people.find(
            (p) => p.name.toLowerCase() === seedFn.myName.toLowerCase(),
          );
          if (me) {
            setRememberedIdentity(roomId, me.id);
            setIdentityId(me.id);
          }
        }
        setRoomModel(seededModel);
      }
      setRoomReady(true);
    });

    return () => {
      cancelled = true;
      manager.destroy();
      if (managerRef.current === manager) {
        managerRef.current = null;
      }
    };
  }, [activeRoom?.roomId, activeRoom?.secretKey, isLocked, ephemeralRoomId]);

  const enterRoom = (roomId, secretKey, seedSpec = null, snapshotParam = '', replaceHistory = false) => {
    pendingSeedRef.current = seedSpec ? { roomId, ...seedSpec } : null;
    const hash = buildRoomHash(roomId, secretKey);
    if (replaceHistory) {
      window.history.replaceState(null, '', hash);
    } else {
      window.history.pushState(null, '', hash);
    }
    setActiveRoom({ roomId, secretKey, snapshotParam: snapshotParam || '' });
  };

  const handleJoinByLink = ({ roomId, secretKey, snapshotParam = '', ephemeral = false }) => {
    if (ephemeral) {
      setEphemeralRoomId(roomId);
      enterRoom(roomId, secretKey, null, snapshotParam);
      return;
    }
    setEphemeralRoomId('');
    const existing = loadActivityIndex().find((item) => item.roomId === roomId);
    if (!existing) {
      upsertActivityIndex({
        roomId,
        secretKey,
        name: t(lang, 'joinLinkSyncingName'),
        date: getLocalIsoDate(),
        baseCurrency: 'HKD',
        peopleCount: 0,
        expenseCount: 0,
      });
    } else {
      upsertActivityIndex({
        ...existing,
        roomId,
        secretKey,
      });
    }
    setSavedActivities(loadActivityIndex());
    enterRoom(roomId, secretKey, null, snapshotParam);
  };

  const handleCreateActivity = ({ name, date, baseCurrency, initialMembers, initialGroups = [], myName }) => {
    setEphemeralRoomId('');
    const { roomId, secretKey } = generateRoomCredentials();
    enterRoom(roomId, secretKey, {
      myName,
      run: (doc) => {
        initializeActivityMeta(doc, {
          id: roomId,
          name,
          date,
          baseCurrency,
          initialMembers,
          initialGroups,
          settlementMode: 'coordinator',
        });
      },
    });
  };

  const handleStartDemo = () => {
    setEphemeralRoomId('');
    const { roomId, secretKey } = generateRoomCredentials();
    enterRoom(roomId, secretKey, {
      myName: 'Karina',
      run: (doc) => {
        seedDemoActivity(doc, roomId, lang);
      },
    });
  };

  const handleImportModel = (parsedModel) => {
    setEphemeralRoomId('');
    const { roomId, secretKey } = generateRoomCredentials();
    enterRoom(roomId, secretKey, {
      run: (doc) => {
        importModelIntoDoc(doc, parsedModel, roomId);
      },
    });
  };

  const handleRotateRoomKey = async (actorName = '') => {
    if (!activeRoom || !roomModel || !managerRef.current) return;
    const oldRoomId = activeRoom.roomId;
    const snapshotModel = roomModel;
    const oldIdentityId = identityId;
    const { roomId: newRoomId, secretKey: newSecretKey } = generateRoomCredentials();

    await managerRef.current.revokeAndCleanupOldRoom(actorName);
    if (ephemeralRoomId !== oldRoomId) {
      removeFromActivityIndex(oldRoomId);
    }
    deleteLocalRoomDatabase(oldRoomId);

    if (ephemeralRoomId === oldRoomId) {
      setEphemeralRoomId('');
    }
    if (oldIdentityId) {
      setRememberedIdentity(newRoomId, oldIdentityId);
    }
    upsertActivityIndex({
      roomId: newRoomId,
      secretKey: newSecretKey,
      name: snapshotModel.activity.name,
      date: snapshotModel.activity.date,
      baseCurrency: snapshotModel.activity.baseCurrency,
      peopleCount: snapshotModel.people.length,
      expenseCount: snapshotModel.expenses.length,
    });
    setSavedActivities(loadActivityIndex());
    setRotatedRoomId(newRoomId);
    enterRoom(
      newRoomId,
      newSecretKey,
      {
        run: (doc) => {
          cloneModelIntoNewDoc(doc, snapshotModel, newRoomId, actorName);
        },
      },
      '',
      true,
    );
  };

  const handleOpenActivity = (item) => {
    setEphemeralRoomId('');
    enterRoom(item.roomId, item.secretKey);
  };

  const handleRemoveActivity = (roomId) => {
    removeFromActivityIndex(roomId);
    setSavedActivities(loadActivityIndex());
  };

  const handleToggleHideActivity = (roomId, nextHidden) => {
    const updated = setActivityHidden(roomId, nextHidden);
    setSavedActivities(updated);
  };

  const handleTogglePrivacyMask = () => {
    setPrivacyMask((prev) => {
      const next = !prev;
      savePrivacyMaskPref(next);
      return next;
    });
  };

  const handleUnlockPin = async (pin) => {
    const res = await verifyPinAndUnlock(pin);
    if (!res.ok) return { ok: false };
    setEncryptedIndexSession(res.aesKey, res.activities);
    setSavedActivities(res.activities);
    setPinConfig(res.config);
    setPinUnlocked(true);
    return { ok: true };
  };

  const handleSetupPin = async (pin, autoLockMinutes) => {
    const currentList = loadActivityIndex();
    const res = await setupPinLock(pin, currentList, { autoLockMinutes });
    setEncryptedIndexSession(res.aesKey, currentList);
    setPinConfig(res.config);
    setPinEnabled(true);
    setPinUnlocked(true);
    setSavedActivities(currentList);
  };

  const handleDisablePin = async (pin) => {
    const currentList = loadActivityIndex();
    const res = await disablePinLock(pin, currentList);
    if (!res.ok) return { ok: false };
    clearEncryptedIndexSession();
    setPinEnabled(false);
    setPinUnlocked(true);
    setPinConfig(null);
    setSavedActivities(loadActivityIndex());
    return { ok: true };
  };

  const handleResetWipePin = () => {
    clearEncryptedIndexSession();
    resetPinAndWipeLocalDevice();
    window.history.pushState(null, '', window.location.pathname + window.location.search);
    setActiveRoom(null);
    setEphemeralRoomId('');
    setPinEnabled(false);
    setPinUnlocked(true);
    setPinConfig(null);
    setPrivacyMask(false);
    setSavedActivities([]);
  };

  const handleBackToLobby = () => {
    if (activeRoom && ephemeralRoomId === activeRoom.roomId) {
      deleteLocalRoomDatabase(activeRoom.roomId);
      clearRoomSyncMeta(activeRoom.roomId);
      setRememberedIdentity(activeRoom.roomId, '');
      setEphemeralRoomId('');
    }
    window.history.pushState(null, '', window.location.pathname + window.location.search);
    setRotatedRoomId('');
    setActiveRoom(null);
  };

  const handleSelectIdentity = (personId) => {
    if (!activeRoom) return;
    if (ephemeralRoomId !== activeRoom.roomId) {
      setRememberedIdentity(activeRoom.roomId, personId);
    }
    setIdentityId(personId);
  };

  if (isLocked) {
    return (
      <PinLockScreen
        lang={lang}
        onUnlock={handleUnlockPin}
        onResetWipe={handleResetWipePin}
      />
    );
  }

  return (
    <>
      {!activeRoom || !roomModel || !managerRef.current ? (
        <Lobby
          lang={lang}
          onLangChange={handleLangChange}
          savedActivities={savedActivities}
          pinEnabled={pinEnabled}
          onOpenPinSettings={() => setPinSettingsOpen(true)}
          onLockNow={handleLockNow}
          privacyMask={privacyMask}
          onTogglePrivacyMask={handleTogglePrivacyMask}
          onToggleHideActivity={handleToggleHideActivity}
          onOpenSecurityGuide={() => setSecurityGuideOpen(true)}
          onCreateActivity={handleCreateActivity}
          onStartDemo={handleStartDemo}
          onOpenActivity={handleOpenActivity}
          onJoinByLink={handleJoinByLink}
          onRemoveActivity={handleRemoveActivity}
          onImportModel={handleImportModel}
        />
      ) : (
        <ActivityRoom
          lang={lang}
          onLangChange={handleLangChange}
          roomId={activeRoom.roomId}
          secretKey={activeRoom.secretKey}
          doc={managerRef.current.doc}
          model={roomModel}
          syncStatus={syncStatus}
          identityId={identityId}
          roomReady={roomReady}
          isEphemeral={ephemeralRoomId === activeRoom.roomId}
          autoOpenShare={rotatedRoomId === activeRoom.roomId}
          onClearAutoOpenShare={() => setRotatedRoomId('')}
          onRotateRoomKey={handleRotateRoomKey}
          onOpenSecurityGuide={() => setSecurityGuideOpen(true)}
          onSelectIdentity={handleSelectIdentity}
          onSyncNow={() => managerRef.current?.syncNow()}
          onBackToLobby={handleBackToLobby}
        />
      )}

      <PinSettingsModal
        open={pinSettingsOpen}
        lang={lang}
        pinEnabled={pinEnabled}
        autoLockMinutes={pinConfig?.autoLockMinutes ?? 5}
        onSetupPin={handleSetupPin}
        onDisablePin={handleDisablePin}
        onLockNow={handleLockNow}
        onClose={() => setPinSettingsOpen(false)}
      />

      <SecurityGuideModal
        open={securityGuideOpen}
        lang={lang}
        onClose={() => setSecurityGuideOpen(false)}
      />
    </>
  );
}
