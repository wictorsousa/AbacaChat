import React from 'react';

export default function ProfileWall({ user = null }) {
  const label = user?.nickname
    ? `Perfil de ${user.nickname}`
    : 'Perfil do usuário';

  return (
    <section
      className="wf-profile-wall-blank"
      data-profile-user-id={user?.id || ''}
      aria-label={label}
    />
  );
}
