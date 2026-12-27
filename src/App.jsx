import React, { useEffect, useRef, useState } from 'react';
import { detectInitialLang, saveLang, t } from './i18n/translations.js';
import { getLocalIsoDate } from './core/utils.js';
import { buildRoomHash, generateRoomCredentials, parseRoomHash } from './sync/crypto.js';
import {
  cloneModelIntoNewDoc,
  deleteLocalRoomDatabase,
  getRememberedIdentity,
  importModelIntoDoc,
  initializeActivityMeta,
  loadActivityIndex,
  readModelFromDoc,
  removeFromActivityIndex,
  seedDemoActivity,
  setRememberedIdentity,
  upsertActivityIndex,
} from './sync/docModel.js';
import { RoomSyncManager } from './sync/syncManager.js';
import Lobby from './components/Lobby.jsx';
import ActivityRoom from './components/ActivityRoom.jsx';

export default function App() {
  const [lang, setLang] = useState(() => detectInitialLang());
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

  useEffect(() => {
    if (!activeRoom) {
      if (managerRef.current) {
        managerRef.current.destroy();
        managerRef.current = null;
      }
      setRoomModel(null);
      setRoomReady(false);
      setSavedActivities(loadActivityIndex());
      return undefined;
    }

    const { roomId, secretKey, snapshotParam } = activeRoom;
    setRoomReady(false);
    setIdentityId(getRememberedIdentity(roomId));

    const manager = new RoomSyncManager({
      roomId,
      secretKey,
      snapshotParam,
      onStateChange: (nextModel) => {
        setRoomModel(nextModel);
        if (nextModel.activity?.name && !nextModel.activity?.revokedAt) {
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
  }, [activeRoom?.roomId, activeRoom?.secretKey]);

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

  const handleJoinByLink = ({ roomId, secretKey, snapshotParam = '' }) => {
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
    const { roomId, secretKey } = generateRoomCredentials();
    enterRoom(roomId, secretKey, {
      myName: 'Karina',
      run: (doc) => {
        seedDemoActivity(doc, roomId, lang);
      },
    });
  };

  const handleImportModel = (parsedModel) => {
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
    removeFromActivityIndex(oldRoomId);
    deleteLocalRoomDatabase(oldRoomId);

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
    enterRoom(item.roomId, item.secretKey);
  };

  const handleRemoveActivity = (roomId) => {
    removeFromActivityIndex(roomId);
    setSavedActivities(loadActivityIndex());
  };

  const handleBackToLobby = () => {
    window.history.pushState(null, '', window.location.pathname + window.location.search);
    setRotatedRoomId('');
    setActiveRoom(null);
  };

  const handleSelectIdentity = (personId) => {
    if (!activeRoom) return;
    setRememberedIdentity(activeRoom.roomId, personId);
    setIdentityId(personId);
  };

  if (!activeRoom || !roomModel || !managerRef.current) {
    return (
      <Lobby
        lang={lang}
        onLangChange={handleLangChange}
        savedActivities={savedActivities}
        onCreateActivity={handleCreateActivity}
        onStartDemo={handleStartDemo}
        onOpenActivity={handleOpenActivity}
        onJoinByLink={handleJoinByLink}
        onRemoveActivity={handleRemoveActivity}
        onImportModel={handleImportModel}
      />
    );
  }

  return (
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
      autoOpenShare={rotatedRoomId === activeRoom.roomId}
      onClearAutoOpenShare={() => setRotatedRoomId('')}
      onRotateRoomKey={handleRotateRoomKey}
      onSelectIdentity={handleSelectIdentity}
      onSyncNow={() => managerRef.current?.syncNow()}
      onBackToLobby={handleBackToLobby}
    />
  );
}
