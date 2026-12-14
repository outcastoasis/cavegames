import "../../styles/components/PollVoterList.css";

export default function PollVoterList({ users }) {
  if (!users.length) return null;

  return <ul className="poll-voter-list" role="list">
    {users.map((user) => <li key={user._id ?? user.displayName}>{user.displayName}</li>)}
  </ul>;
}
