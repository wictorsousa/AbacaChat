import { useCallback, useEffect, useState } from "react";
import {
  apiFetchBlobUrl,
  apiRequest,
  clearSession,
  getStoredSession,
  saveSession,
} from "./api/client.js";
import { base64ToImageSrc } from "./utils/media.js";
import { startRealtimeStream } from "./api/realtime.js";
import { useRealtimeSubscription } from "./hooks/useRealtimeSubscription.js";
import Login from "./pages/Login.jsx";
import CreateAccountStepOne from "./pages/CreateAccountStepOne.jsx";
import CreateAccountStepTwo from "./pages/CreateAccountStepTwo.jsx";
import InterestsSelection from "./pages/InterestsSelection.jsx";
import WelcomeScreen from "./pages/WelcomeScreen.jsx";
import CommunityWall from "./pages/CommunityWall.jsx";
import CreateCommunityWall from "./pages/CreateCommunityWall.jsx";
import ProfileWall from "./pages/ProfileWall.jsx";
import SettingsWall from "./pages/SettingsWall.jsx";

export default function App() {
  const [session, setSession] = useState(() => getStoredSession());
  const [sessionChecked, setSessionChecked] = useState(() => !getStoredSession().token);

  // Controle das telas de autenticação (Login vs. Criar conta em 3 etapas)
  const [authView, setAuthView] = useState("login"); // "login" | "register"
  const [registerStep, setRegisterStep] = useState(1); // 1 | 2 | 3
  const [stepOneData, setStepOneData] = useState({});
  const [stepTwoData, setStepTwoData] = useState({});
  const [pendingSession, setPendingSession] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [registerError, setRegisterError] = useState("");
  const [interestsError, setInterestsError] = useState("");
  const [avatarUploadFailed, setAvatarUploadFailed] = useState(false);

  // Estado da área logada (comunidades e parede selecionada)
  const [communities, setCommunities] = useState([]);
  const [memberCommunities, setMemberCommunities] = useState([]);
  const [followingUsers, setFollowingUsers] = useState([]);
  const [discoverableUsers, setDiscoverableUsers] = useState([]);
  const [recommendedUsers, setRecommendedUsers] = useState([]);
  const [recommendedCommunities, setRecommendedCommunities] = useState([]);
  const [selectedCommunityId, setSelectedCommunityId] = useState(null);
  const [selectedProfileUser, setSelectedProfileUser] = useState(null);
  const [activeWall, setActiveWall] = useState("welcome"); // "welcome" | "community" | "create-community" | "profile" | "settings"
  const [userAvatarUrl, setUserAvatarUrl] = useState("");
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  useEffect(() => {
    const { token } = getStoredSession();
    if (!token) {
      setSessionChecked(true);
      return;
    }
    let cancelled = false;
    apiRequest("/authentication/me")
      .then(async (me) => {
        if (cancelled) return;
        const userDetails = await apiRequest(`/user/${encodeURIComponent(me.id)}`);
        if (cancelled) return;
        const user = {
          id: me.id,
          nickname: userDetails?.nickname || me.nickname,
          handle: userDetails?.handle || me.handle,
          email: userDetails?.email || me.email,
          description: userDetails?.description ?? null,
        };
        saveSession(token, user);
        setSession({ token, user });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.status === 401 || err?.status === 403) {
          clearSession();
          setSession({ token: null, user: null });
        }
      })
      .finally(() => {
        if (!cancelled) setSessionChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resetSessionState = useCallback(() => {
    clearSession();
    setSession({ token: null, user: null });
    setCommunities([]);
    setMemberCommunities([]);
    setFollowingUsers([]);
    setDiscoverableUsers([]);
    setRecommendedUsers([]);
    setRecommendedCommunities([]);
    setSelectedCommunityId(null);
    setSelectedProfileUser(null);
    setActiveWall("welcome");
    setUserAvatarUrl("");
    setAvatarVersion(0);
    setNotifications([]);
    setIsNotificationsOpen(false);
    setAuthView("login");
    setRegisterStep(1);
    setStepOneData({});
    setStepTwoData({});
    setAuthError("");
    setPendingSession(null);
    setSessionChecked(true);
  }, []);

  useEffect(() => {
    function handleUnauthorized() {
      resetSessionState();
    }
    window.addEventListener("abacachat:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("abacachat:unauthorized", handleUnauthorized);
  }, [resetSessionState]);

  useEffect(() => {
    if (!session.token) {
      setCommunities([]);
      setSelectedCommunityId(null);
      return;
    }
    let cancelled = false;
    apiRequest("/kernel/communities?take=50")
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setCommunities(list);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session.token]);

  const loadMemberCommunities = useCallback(async () => {
    if (!session.token || !session.user?.id) {
      setMemberCommunities([]);
      return;
    }
    try {
      const list = await apiRequest(
        `/kernel/communities?member_id=${encodeURIComponent(session.user.id)}&take=100`
      );
      if (Array.isArray(list)) {
        setMemberCommunities(list);
      }
    } catch {
      // Mantém o estado atual se o kernel estiver indisponível
    }
  }, [session.token, session.user?.id]);

  useEffect(() => {
    loadMemberCommunities();
  }, [loadMemberCommunities]);

  const loadFollowingUsers = useCallback(async () => {
    if (!session.token || !session.user?.id) {
      setFollowingUsers([]);
      return;
    }
    try {
      const list = await apiRequest(`/user/following/${session.user.id}`);
      if (Array.isArray(list)) {
        setFollowingUsers(list);
      }
    } catch {
      // Mantém o estado atual se o serviço user estiver indisponível
    }
  }, [session.token, session.user?.id]);

  useEffect(() => {
    loadFollowingUsers();
  }, [loadFollowingUsers]);

  const loadRecommendations = useCallback(async () => {
    if (!session.token || !session.user?.id) {
      setRecommendedUsers([]);
      setRecommendedCommunities([]);
      return;
    }

    const [usersResult, communitiesResult] = await Promise.allSettled([
      apiRequest("/recommendation/users?limit=10"),
      apiRequest("/recommendation/communities?limit=10"),
    ]);

    if (usersResult.status === "fulfilled" && Array.isArray(usersResult.value)) {
      setRecommendedUsers(
        usersResult.value
          .filter((rec) => rec.userId && rec.userId !== session.user.id)
          .map((rec) => ({
            id: rec.userId,
            label: rec.nickname || rec.handle || "Usuário",
            handle: rec.handle || "",
            reason: rec.reason || "",
            raw: rec,
          }))
      );
    }

    if (
      communitiesResult.status === "fulfilled" &&
      Array.isArray(communitiesResult.value)
    ) {
      const items = await Promise.all(
        communitiesResult.value.map(async (rec) => {
          const fallback = {
            id: rec.roomId,
            label: rec.roomName,
            handle: "",
            reason: rec.reason || "",
            raw: { ...rec, id: rec.roomId, nickname: rec.roomName },
          };
          const known = communities.find((item) => item.id === rec.roomId);
          if (known) {
            return {
              ...fallback,
              label: known.nickname || fallback.label,
              handle: known.handle || "",
              avatarSrc: base64ToImageSrc(known.profile),
              raw: known,
            };
          }
          try {
            const full = await apiRequest(`/kernel/communities/${rec.roomId}`);
            return {
              ...fallback,
              label: full.nickname || fallback.label,
              handle: full.handle || "",
              avatarSrc: base64ToImageSrc(full.profile),
              raw: full,
            };
          } catch {
            return fallback;
          }
        })
      );
      setRecommendedCommunities(items);
    }
  }, [communities, session.token, session.user?.id]);

  useEffect(() => {
    loadRecommendations();
  }, [loadRecommendations]);

  // Agrega usuários conhecidos (seguindo, seguidores, recomendações, donos,
  // membros e autores de posts) para resultados instantâneos na busca.
  // A busca remota por usuários desconhecidos usa GET /user/search.
  useEffect(() => {
    if (!session.token || !session.user?.id) {
      setDiscoverableUsers([]);
      return;
    }

    let cancelled = false;

    async function loadDiscoverableUsers() {
      const usersById = new Map();
      const upsertUser = (u) => {
        if (!u?.id) return;
        const prev = usersById.get(u.id) || {};
        usersById.set(u.id, {
          id: u.id,
          label: u.nickname || prev.label || u.handle || "Usuário",
          handle: u.handle || prev.handle || "",
          type: "user",
          raw: { ...prev.raw, ...u },
        });
      };

      upsertUser(session.user);

      const [followingList, followersList, recommendedList, postsList, ...memberLists] =
        await Promise.all([
          apiRequest(`/user/following/${session.user.id}`).catch(() => []),
          apiRequest(`/user/followers/${session.user.id}`).catch(() => []),
          apiRequest("/recommendation/users?limit=50").catch(() => []),
          apiRequest("/kernel/posts?take=50").catch(() => []),
          ...communities.slice(0, 15).map((comm) =>
            apiRequest(`/kernel/communities/${comm.id}/members?take=50`).catch(() => [])
          ),
        ]);

      if (cancelled) return;

      if (Array.isArray(followingList)) {
        followingList.forEach(upsertUser);
      }
      if (Array.isArray(followersList)) {
        followersList.forEach(upsertUser);
      }
      if (Array.isArray(recommendedList)) {
        recommendedList.forEach((rec) =>
          upsertUser({
            id: rec.userId,
            nickname: rec.nickname || rec.handle || "Usuário",
            handle: rec.handle || "",
          })
        );
      }

      const candidateIds = new Set();
      communities.forEach((c) => {
        if (c.owner_id) candidateIds.add(c.owner_id);
      });
      if (Array.isArray(postsList)) {
        postsList.forEach((p) => {
          if (p.author_id) candidateIds.add(p.author_id);
        });
      }
      memberLists.forEach((members) => {
        if (Array.isArray(members)) {
          members.forEach((m) => {
            if (m.user_id) candidateIds.add(m.user_id);
          });
        }
      });

      const missingIds = Array.from(candidateIds)
        .filter((id) => !usersById.has(id))
        .slice(0, 40);

      if (missingIds.length > 0) {
        const fetchedProfiles = await Promise.all(
          missingIds.map((id) => apiRequest(`/user/${id}`).catch(() => null))
        );
        if (cancelled) return;
        fetchedProfiles.forEach(upsertUser);
      }

      setDiscoverableUsers(Array.from(usersById.values()));
    }

    loadDiscoverableUsers();

    return () => {
      cancelled = true;
    };
  }, [session.token, session.user, communities]);

  useEffect(() => {
    if (!session.token || !session.user?.id) {
      setUserAvatarUrl("");
      return;
    }

    let cancelled = false;
    let objectUrl = "";

    apiFetchBlobUrl(`/user/profile/${session.user.id}?v=${avatarVersion}`, {
      token: session.token,
    })
      .then((url) => {
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url || "";
        setUserAvatarUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setUserAvatarUrl("");
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [session.token, session.user?.id, avatarVersion]);

  const loadNotifications = useCallback(
    async ({ showLoading = false } = {}) => {
      if (!session.token) return;
      if (showLoading) setNotificationsLoading(true);
      try {
        const list = await apiRequest("/notification/");
        if (Array.isArray(list)) {
          setNotifications(list);
        }
      } catch {
        // Mantém o estado atual se o serviço de notificações estiver indisponível
      } finally {
        if (showLoading) setNotificationsLoading(false);
      }
    },
    [session.token]
  );

  useEffect(() => {
    if (!session.token) {
      setNotifications([]);
      setIsNotificationsOpen(false);
      return;
    }

    loadNotifications();
    const intervalId = setInterval(() => {
      loadNotifications();
    }, 30000);

    return () => clearInterval(intervalId);
  }, [session.token, loadNotifications]);

  useEffect(() => {
    if (!session.token) return undefined;
    return startRealtimeStream(session.token);
  }, [session.token]);

  useRealtimeSubscription((event) => {
    if (!event?.type || !session.token || !session.user?.id) return;

    if (event.type === "NOTIFICATION_CREATED" && event.notification) {
      const incoming = event.notification;
      setNotifications((prev) => {
        if (prev.some((item) => item.id === incoming.id)) {
          return prev;
        }
        return [incoming, ...prev];
      });
      return;
    }

    if (event.type === "RECOMMENDATION_CREATED") {
      void loadRecommendations();
      return;
    }

    if (
      event.type === "ROOM_CREATED" ||
      event.type === "ROOM_UPDATED" ||
      event.type === "ROOM_DELETED"
    ) {
      apiRequest("/kernel/communities?take=50")
        .then((list) => {
          if (Array.isArray(list)) {
            setCommunities(list);
          }
        })
        .catch(() => {});
      void loadMemberCommunities();
      if (event.type === "ROOM_DELETED" && event.roomId === selectedCommunityId) {
        setSelectedCommunityId(null);
        setActiveWall("welcome");
      }
      return;
    }

    if (
      (event.type === "ROOM_MEMBER_JOINED" || event.type === "ROOM_MEMBER_LEFT") &&
      event.userId === session.user.id
    ) {
      void loadMemberCommunities();
      return;
    }

    if (
      (event.type === "USER_FOLLOWED" || event.type === "USER_UNFOLLOWED") &&
      event.followerId === session.user.id
    ) {
      void loadFollowingUsers();
      void loadRecommendations();
      return;
    }

    if (event.type === "USER_UPDATED" && event.entityId === session.user.id) {
      apiRequest(`/user/${session.user.id}`)
        .then((updated) => {
          if (updated) handleUserUpdated(updated);
        })
        .catch(() => {});
      return;
    }

    if (event.type === "USER_PROFILE_UPDATED" && event.entityId === session.user.id) {
      setAvatarVersion((prev) => prev + 1);
    }
  });

  function handleToggleNotifications() {
    setIsNotificationsOpen((prev) => {
      const next = !prev;
      if (next) {
        loadNotifications({ showLoading: true });
      }
      return next;
    });
  }

  async function handleMarkNotificationRead(notificationId) {
    if (!notificationId) return;
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notificationId ? { ...item, is_read: true } : item
      )
    );
    try {
      await apiRequest(`/notification/${encodeURIComponent(notificationId)}/read`, {
        method: "PATCH",
      });
    } catch {
      // Silencioso para não travar a interface
    }
  }

  async function handleMarkAllNotificationsRead() {
    const unread = notifications.filter((item) => !item.is_read);
    if (unread.length === 0) return;

    setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
    await Promise.all(
      unread.map((item) =>
        apiRequest(`/notification/${encodeURIComponent(item.id)}/read`, {
          method: "PATCH",
        }).catch(() => null)
      )
    );
  }

  function handleAuthenticated(token, user) {
    saveSession(token, user);
    setSession({ token, user });
  }

  function handleLogout() {
    resetSessionState();
  }

  function handleOpenUserProfile(targetUser) {
    setSelectedProfileUser(targetUser || null);
    setActiveWall("profile");
  }

  function resetRegistration() {
    setAuthView("login");
    setRegisterStep(1);
    setStepOneData({});
    setStepTwoData({});
    setPendingSession(null);
    setIsRegistering(false);
    setIsFinishing(false);
    setRegisterError("");
    setInterestsError("");
    setAvatarUploadFailed(false);
  }

  function handleOpenRegister() {
    resetRegistration();
    setAuthView("register");
  }

  function handleStepOneNext(data) {
    setStepOneData(data);
    setRegisterError("");
    setRegisterStep(2);
  }

  async function handleStepTwoFinish(data) {
    if (isRegistering) return;
    setStepTwoData(data);
    setRegisterError("");
    setIsRegistering(true);
    try {
      const response = await apiRequest("/authentication/register", {
        method: "POST",
        body: JSON.stringify({
          nickname: stepOneData.nickname?.trim(),
          handle: stepOneData.handle?.trim(),
          email: stepOneData.email?.trim(),
          password: stepOneData.senha,
          description: data.description?.trim() || null,
          gender: data.gender || null,
        }),
      });
      const registeredUser = response.user || {};
      setPendingSession({
        token: response.accessToken,
        user: {
          id: registeredUser.id,
          nickname: registeredUser.nickname || stepOneData.nickname,
          handle: registeredUser.handle || stepOneData.handle,
          email: registeredUser.email || stepOneData.email,
        },
      });
      setRegisterStep(3);
    } catch (err) {
      setRegisterError(err.message || "Não foi possível concluir o cadastro.");
    } finally {
      setIsRegistering(false);
    }
  }

  async function handleInterestsComplete(selectedIds, { skipAvatar = false } = {}) {
    if (isFinishing || !pendingSession?.token) return;
    setInterestsError("");
    setIsFinishing(true);
    try {
      await Promise.all(
        selectedIds.map((id) =>
          apiRequest(`/topics/me/interests/${encodeURIComponent(id)}`, {
            method: "POST",
            token: pendingSession.token,
          }).catch((err) => {
            if (/já existe/i.test(err.message)) return null;
            throw err;
          })
        )
      );

      if (!skipAvatar && stepOneData.avatarFile) {
        const formData = new FormData();
        formData.append("file", stepOneData.avatarFile);
        try {
          await apiRequest(`/user/profile/${pendingSession.user.id}`, {
            method: "PATCH",
            body: formData,
            token: pendingSession.token,
          });
        } catch (err) {
          setAvatarUploadFailed(true);
          throw new Error(
            `Interesses salvos, mas falhou ao enviar a foto (${err.message}). Você pode tentar novamente ou entrar sem foto.`
          );
        }
      }

      handleAuthenticated(pendingSession.token, pendingSession.user);
      resetRegistration();
    } catch (err) {
      setInterestsError(err.message || "Não foi possível salvar o cadastro.");
    } finally {
      setIsFinishing(false);
    }
  }

  async function handleCreateCommunity(payload, selectedTopicIds = []) {
    const created = await apiRequest("/kernel/communities", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (selectedTopicIds.length > 0) {
      await Promise.all(
        selectedTopicIds.map((topicId) =>
          apiRequest(`/topics/communities/${created.id}/topics/${topicId}`, {
            method: "POST",
          }).catch(() => null)
        )
      );
    }

    setCommunities((prev) =>
      prev.some((c) => c.id === created.id) ? prev : [created, ...prev]
    );
    setMemberCommunities((prev) =>
      prev.some((item) => item.id === created.id) ? prev : [created, ...prev]
    );
    setSelectedCommunityId(created.id);
    setActiveWall("community");
    return created;
  }

  if (!sessionChecked) {
    return (
      <main className="wf-screen">
        <p className="wf-status">Validando sessão…</p>
      </main>
    );
  }

  if (!session.token || !session.user) {
    if (authView === "register") {
      if (registerStep === 1) {
        return (
          <CreateAccountStepOne
            initialData={stepOneData}
            onNext={handleStepOneNext}
            onBackToLogin={resetRegistration}
          />
        );
      }

      if (registerStep === 2) {
        return (
          <CreateAccountStepTwo
            avatarFile={stepOneData.avatarFile}
            nickname={stepOneData.nickname}
            handle={stepOneData.handle}
            initialData={stepTwoData}
            onBack={() => setRegisterStep(1)}
            onFinish={handleStepTwoFinish}
            isLoading={isRegistering}
            error={registerError}
          />
        );
      }

      return (
        <InterestsSelection
          token={pendingSession?.token}
          onComplete={(ids) => handleInterestsComplete(ids)}
          onSkipAvatar={
            avatarUploadFailed
              ? (ids) => handleInterestsComplete(ids, { skipAvatar: true })
              : null
          }
          isLoading={isFinishing}
          error={interestsError}
        />
      );
    }

    return (
      <Login
        onAuthenticated={handleAuthenticated}
        onCreateAccount={handleOpenRegister}
      />
    );
  }

  const activeCommunity =
    communities.find((c) => c.id === selectedCommunityId) || null;

  function handleUserUpdated(updated) {
    const nextUser = {
      ...session.user,
      nickname: updated.nickname || session.user.nickname,
      handle: updated.handle || session.user.handle,
      email: updated.email || session.user.email,
      description:
        updated.description !== undefined
          ? updated.description
          : session.user.description,
    };
    saveSession(session.token, nextUser);
    setSession({ token: session.token, user: nextUser });
  }

  function renderMainWall() {
    if (activeWall === "create-community") {
      return (
        <CreateCommunityWall
          onCreate={handleCreateCommunity}
          onCancel={() => setActiveWall(activeCommunity ? "community" : "welcome")}
        />
      );
    }

    if (activeWall === "profile") {
      return (
        <ProfileWall
          user={selectedProfileUser || session.user}
          currentUser={session.user}
          currentUserAvatarUrl={userAvatarUrl}
          communities={communities}
          onFollowChanged={() => {
            loadFollowingUsers();
            loadRecommendations();
          }}
          onSelectCommunity={(comm) => {
            setSelectedProfileUser(null);
            setSelectedCommunityId(comm.id);
            setActiveWall("community");
          }}
        />
      );
    }

    if (activeWall === "settings") {
      return (
        <SettingsWall
          user={session.user}
          onClose={() => setActiveWall("welcome")}
          onUserUpdated={handleUserUpdated}
          onAvatarUpdated={() => setAvatarVersion((prev) => prev + 1)}
        />
      );
    }

    if (activeWall === "community" && activeCommunity) {
      return (
        <CommunityWall
          community={activeCommunity}
          currentUser={session.user}
          currentUserAvatarUrl={userAvatarUrl}
          onSelectUser={handleOpenUserProfile}
          onCommunityUpdated={(updated) => {
            setCommunities((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            setMemberCommunities((prev) =>
              prev.map((item) =>
                item.id === updated.id ? { ...item, ...updated } : item
              )
            );
            loadMemberCommunities();
          }}
        />
      );
    }

    return null;
  }

  return (
    <WelcomeScreen
      user={session.user}
      userAvatarUrl={userAvatarUrl}
      searchableUsers={discoverableUsers}
      communities={communities}
      memberCommunities={memberCommunities}
      recommendedUsers={recommendedUsers}
      recommendedCommunities={recommendedCommunities}
      onRefreshRecommendations={loadRecommendations}
      friends={followingUsers}
      activeCommunityId={activeWall === "community" ? selectedCommunityId : null}
      activeFriendId={activeWall === "profile" ? selectedProfileUser?.id : null}
      isCreatingCommunity={activeWall === "create-community"}
      isProfileActive={
        activeWall === "profile" &&
        (!selectedProfileUser || selectedProfileUser.id === session.user?.id)
      }
      isSettingsActive={activeWall === "settings"}
      notifications={notifications}
      notificationsLoading={notificationsLoading}
      isNotificationsOpen={isNotificationsOpen}
      onToggleNotifications={handleToggleNotifications}
      onCloseNotifications={() => setIsNotificationsOpen(false)}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onSelectCommunity={(comm) => {
        setSelectedProfileUser(null);
        if (comm?.id) {
          setCommunities((prev) =>
            prev.some((item) => item.id === comm.id) ? prev : [comm, ...prev]
          );
        }
        setSelectedCommunityId(comm.id);
        setActiveWall("community");
      }}
      onSelectFriend={(friend) =>
        handleOpenUserProfile({
          id: friend.id,
          nickname: friend.label,
          handle: friend.handle || "",
        })
      }
      onSelectHome={() => {
        setSelectedProfileUser(null);
        setSelectedCommunityId(null);
        setActiveWall("welcome");
      }}
      onOpenCreateCommunity={() => {
        setSelectedProfileUser(null);
        setActiveWall((prev) =>
          prev === "create-community"
            ? activeCommunity
              ? "community"
              : "welcome"
            : "create-community"
        );
      }}
      onOpenProfile={() => handleOpenUserProfile(session.user)}
      onOpenSettings={() => {
        setSelectedProfileUser(null);
        setActiveWall("settings");
      }}
      onLogout={handleLogout}
    >
      {renderMainWall()}
    </WelcomeScreen>
  );
}
