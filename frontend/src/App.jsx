import { useCallback, useEffect, useState } from "react";
import {
  apiFetchBlobUrl,
  apiRequest,
  clearSession,
  getStoredSession,
  saveSession,
} from "./api/client.js";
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
  const [discoverableUsers, setDiscoverableUsers] = useState([]);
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
    if (!token) return;
    let cancelled = false;
    apiRequest("/authentication/me")
      .then((me) => {
        if (cancelled) return;
        const user = { id: me.id, nickname: me.nickname, handle: me.handle, email: me.email };
        saveSession(token, user);
        setSession({ token, user });
      })
      .catch(() => {
        if (cancelled) return;
        clearSession();
        setSession({ token: null, user: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Sem endpoint /user/search no serviço de usuários (fora de frontend/),
  // agregamos usuários conhecidos pelos endpoints já existentes (seguindo,
  // seguidores, recomendações, donos, membros e autores de posts) para busca em tempo real.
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
    clearSession();
    setSession({ token: null, user: null });
    setCommunities([]);
    setDiscoverableUsers([]);
    setSelectedCommunityId(null);
    setSelectedProfileUser(null);
    setActiveWall("welcome");
    setUserAvatarUrl("");
    setAvatarVersion(0);
    setNotifications([]);
    setIsNotificationsOpen(false);
    resetRegistration();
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

    setCommunities((prev) => [created, ...prev]);
    setSelectedCommunityId(created.id);
    setActiveWall("community");
    return created;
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
          onSelectCommunity={(comm) => {
            setSelectedProfileUser(null);
            setSelectedCommunityId(comm.id);
            setActiveWall("community");
          }}
          onOpenCreateCommunity={() => {
            setSelectedProfileUser(null);
            setActiveWall("create-community");
          }}
          onOpenSettings={() => {
            setSelectedProfileUser(null);
            setActiveWall("settings");
          }}
          onUserUpdated={handleUserUpdated}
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
          onCommunityUpdated={(updated) =>
            setCommunities((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            )
          }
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
