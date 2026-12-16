import { useState, useEffect } from 'react';

export default function MeetingSummary({ meetingData }) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="meeting-summary">
      <div className="summary-header">
        <h2>Meeting Summary</h2>
        <button onClick={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? 'Collapse' : 'Expand'}
        </button>
      </div>
      <div className="summary-content" style={{ maxHeight: isExpanded ? 'auto' : '200px', overflow: 'hidden' }}>
        <p><strong>Minutes:</strong> {meetingData.minutes || 'None available'}</p>
        <p><strong>Key Takeaways:</strong> {meetingData.takeaways || 'None available'}</p>
      </div>
    </div>
  );
}

// Add this to your renderer component to use:
// import MeetingSummary from './MeetingSummary';
// const MeetingComponent = () => (
//   <div>
//     <MeetingSummary meetingData={yourMeetingData} />
//   </div>
// );
// export default MeetingComponent;