// frontend/src/components/LogoutButton.jsx
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/authState";
import { approveNextUnload, confirmDiscardChanges } from "../services/pendingChanges";

export default function LogoutButton() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    if (!(await confirmDiscardChanges())) return;
    approveNextUnload();
    logout(); // Token + User entfernen
    navigate("/login"); // Weiterleitung
  };

  return (
    <button
      onClick={handleLogout}
      style={{ position: "absolute", top: 10, right: 10 }}
    >
      Logout
    </button>
  );
}
