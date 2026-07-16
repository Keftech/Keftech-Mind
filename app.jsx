const { useState, useRef, useEffect } = React;

function Icon({ children, spin = false, className = "" }) {
  return (
    <span className={`inline-flex items-center justify-center leading-none ${spin ? "animate-spin" : ""} ${className}`}>
      {children}
    </span>
  );
}

// Matches IBBU Lapai's actual faculty/department structure (ibbu.edu.ng)
const FACULTIES = {
  "Natural Sciences": ["Biochemistry", "Biology", "Biotechnology", "Chemistry", "Computer Science", "Geography", "Mathematics", "Microbiology", "Physics"],
  "Applied Sciences": ["Food Science & Technology", "Geology and Mining"],
  "Management Sciences": ["Accounting", "Business Administration", "Economics", "Political Science", "Public Administration", "Sociology", "Transport Management"],
  "Agriculture": ["Agric Economics & Extension", "Animal Production", "Crop Production"],
  "Education & Arts": ["Continuing Education", "Counselling Psychology", "History & International Studies", "Human Kinetics", "Science Education"],
  "Languages & Communication Studies": ["Arabic", "English Language", "French", "Mass Communication"],
  "Law": ["Common & Islamic Law"],
  "General Studies (GST)": ["Use of English", "Nigerian Peoples & Culture", "Philosophy & Logic", "Entrepreneurship Studies"],
};

const SAMPLE_TOPICS = {
  "Geology and Mining": ["Rock Cycle", "Plate Tectonics", "Mineral Identification", "Ore Genesis"],
  "Chemistry": ["Naming Organic Compounds", "Balancing Equations", "Periodic Trends", "Acids & Bases"],
  "Physics": ["Electromagnetism", "Newton's Laws", "Circuits", "Waves & Optics"],
  "Biology": ["Plant & Animal Cells", "Heredity & Genes", "Photosynthesis", "Human Anatomy"],
  "Mathematics": ["Differentiation", "Integration", "Matrices", "Probability"],
  "Economics": ["Demand & Supply", "Inflation", "Elasticity", "Market Structures"],
  "Accounting": ["Double Entry", "Depreciation", "Final Accounts", "Ratio Analysis"],
};

// Subjects where explanations should lean almost entirely on worked, step-by-step
// calculation examples rather than prose-heavy conceptual writing.
const CALCULATION_HEAVY = ["Mathematics", "Physics", "Chemistry", "Accounting", "Economics", "Biochemistry", "Geology and Mining"];

const FREE_DAILY_LIMIT = 10;
const USAGE_KEY = "ktsc_usage";

function getWeekStart() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function getUsage() {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    const weekStart = getWeekStart();
    if (!raw) return { weekStart, count: 0 };
    const parsed = JSON.parse(raw);
    return parsed.weekStart === weekStart ? parsed : { weekStart, count: 0 };
  } catch {
    return { weekStart: getWeekStart(), count: 0 };
  }
}

function recordUsage() {
  const usage = getUsage();
  usage.count += 1;
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(usage)); } catch {}
  return usage;
}

async function callClaude(prompt, maxTokens = 1000) {
  const response = await fetch("/.netlify/functions/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, max_tokens: maxTokens }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || "Request failed");
  }
  const data = await response.json();
  return data.text;
}

// Robust extraction: finds the first balanced [...] or {...} block instead of
// naively using lastIndexOf, which breaks when the model adds trailing text.
function extractJson(text) {
  const cleaned = text.replace(/```json|```/g, "").trim();
  const openChar = cleaned.indexOf("[") === -1 ? "{" : (cleaned.indexOf("{") === -1 ? "[" : (cleaned.indexOf("[") < cleaned.indexOf("{") ? "[" : "{"));
  const closeChar = openChar === "[" ? "]" : "}";
  const start = cleaned.indexOf(openChar);
  if (start === -1) throw new Error("No JSON found");
  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === openChar) depth++;
    if (cleaned[i] === closeChar) depth--;
    if (depth === 0) {
      return JSON.parse(cleaned.slice(start, i + 1));
    }
  }
  throw new Error("Unbalanced JSON");
}

async function callClaudeForJson(prompt, maxTokens, retries = 1) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const text = await callClaude(prompt, maxTokens);
      return extractJson(text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function StudyCompanion() {
  const [faculty, setFaculty] = useState("Applied Sciences");
  const [subject, setSubject] = useState("Geology and Mining");
  const [topic, setTopic] = useState("");
  const [showFacultyPicker, setShowFacultyPicker] = useState(false);
  const [stage, setStage] = useState("input"); // input | explaining | explained
  const [explanation, setExplanation] = useState("");
  const [panel, setPanel] = useState(null); // null | 'mcq' | 'likely'
  const [panelLoading, setPanelLoading] = useState(false);
  const [quiz, setQuiz] = useState(null);
  const [likely, setLikely] = useState(null);
  const [answers, setAnswers] = useState({});
  const [revealed, setRevealed] = useState({});
  const [likelyRevealed, setLikelyRevealed] = useState({});
  const [error, setError] = useState("");
  const [usage, setUsage] = useState(getUsage());
  const inputRef = useRef(null);

  useEffect(() => {
    if (stage === "input") inputRef.current?.focus();
  }, [stage]);

  const handleExplain = async () => {
    if (!topic.trim()) return;
    if (usage.count >= FREE_DAILY_LIMIT) {
      setStage("locked");
      return;
    }
    setError("");
    setStage("explaining");
    setPanel(null);
    setQuiz(null);
    setLikely(null);
    setAnswers({});
    setRevealed({});
    setLikelyRevealed({});
    try {
      const prompt = `You are a patient, thorough tutor helping a Nigerian university student fully understand "${topic}" in "${subject}" (${faculty}).

First, judge for yourself whether "${topic}" specifically is a computational topic (mastering it means solving formulas or numeric problems) or a conceptual topic (mastering it means understanding ideas, processes, or theory). Do not assume based on the subject alone — ${subject} can contain both kinds of topics, and this specific one may be either.

If it is computational: dedicate almost the entire explanation to 2-3 fully worked example problems, solved step by step (state the formula, substitute values, show the arithmetic, give the final answer with correct units), going from a simple case to a harder one, plus common calculation mistakes and how to avoid them.

If it is conceptual: explain in clear plain language, structured into 3-5 labeled sections each with a short explanation and a worked example or relatable analogy where useful, plus common conceptual mistakes or confusions.

End with a short line on why this matters or how it's typically tested.

Write 450-600 words. Use plain sentence-case section labels followed by a colon, no markdown asterisks or bold symbols, no LaTeX. Do not restate the topic name as a title.`;
      const text = await callClaude(prompt, 1500);
      setExplanation(text.trim());
      setUsage(recordUsage());
      setStage("explained");
    } catch (e) {
      setError("Couldn't generate the explanation. Please try again.");
      setStage("input");
    }
  };

  const handleQuiz = async () => {
    setError("");
    setPanel("mcq");
    setPanelLoading(true);
    setAnswers({});
    setRevealed({});
    try {
      const prompt = `Create exactly 5 multiple choice questions testing understanding of "${topic}" in "${subject}", for a Nigerian university student. First judge whether "${topic}" specifically is computational or conceptual — do not assume based on the subject alone. If computational, make at least 3 of the 5 questions numeric problems the student must actually solve (give specific numbers), with the explanation field showing the key calculation step. If conceptual, focus on definitions, comparisons, and applied understanding rather than forcing in calculations.

Respond with ONLY a raw JSON array, nothing before or after it, no markdown fences. Keep each explanation field under 20 words so the response stays compact. Exact shape:
[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]`;
      const parsed = await callClaudeForJson(prompt, 1200);
      setQuiz(parsed);
    } catch (e) {
      setError("The quiz didn't load properly. Please try again.");
      setPanel(null);
    } finally {
      setPanelLoading(false);
    }
  };
  const handleLikely = async () => {
    setError("");
    setPanel("likely");
    setPanelLoading(true);
    setLikelyRevealed({});
    try {
      const prompt = `You are an experienced Nigerian university lecturer setting a course test on "${topic}" in "${subject}" (${faculty}). Predict the 4 most likely exam questions on this topic, in the pattern typical of Nigerian university exams. First judge whether "${topic}" specifically is computational or conceptual — do not assume based on the subject alone. If computational, most questions should be numeric problems to solve (e.g. "Calculate...", "Determine..."). If conceptual, use patterns like "Define...", "Differentiate between...", "Explain three factors...", "With the aid of examples, discuss..."

For each question also give the key points a strong answer would need to cover (3-5 short bullet points, not full sentences), and an approximate mark allocation typical for such a question (e.g. "10 marks").

Respond with ONLY a raw JSON array, nothing before or after it, no markdown fences. Exact shape:
[{"question":"...","marks":"10 marks","keyPoints":["...","...","..."]}]`;
      const parsed = await callClaudeForJson(prompt, 1200);
      setLikely(parsed);
    } catch (e) {
      setError("The likely-questions list didn't load properly. Please try again.");
      setPanel(null);
    } finally {
      setPanelLoading(false);
    }
  };

  const selectAnswer = (qIndex, optIndex) => {
    if (revealed[qIndex]) return;
    setAnswers((prev) => ({ ...prev, [qIndex]: optIndex }));
    setRevealed((prev) => ({ ...prev, [qIndex]: true }));
  };

  const toggleLikelyReveal = (i) => {
    setLikelyRevealed((prev) => ({ ...prev, [i]: !prev[i] }));
  };

  const score = quiz ? quiz.reduce((acc, q, i) => acc + (answers[i] === q.correctIndex ? 1 : 0), 0) : 0;
  const allAnswered = quiz && Object.keys(revealed).length === quiz.length;

  const reset = () => {
    setStage("input");
    setTopic("");
    setExplanation("");
    setPanel(null);
    setQuiz(null);
    setLikely(null);
    setAnswers({});
    setRevealed({});
    setLikelyRevealed({});
    setError("");
  };

  return (
    <div className="min-h-screen w-full bg-[#0B1220] text-[#E8EAF2] font-sans">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Sora:wght@500;600;700;800&family=Inter:wght@400;500;600&display=swap');
        .font-display { font-family: 'Sora', sans-serif; }
        .font-sans { font-family: 'Inter', sans-serif; }
        .grain { background-image: radial-gradient(#ffffff08 1px, transparent 1px); background-size: 22px 22px; }
        .card-edge { border: 1px solid rgba(201,162,39,0.18); }
        .tab-notch::before {
          content: '';
          position: absolute;
          top: -1px; left: 20px;
          width: 46px; height: 10px;
          background: #C9A227;
          border-radius: 0 0 4px 4px;
        }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(8px);} to { opacity:1; transform: translateY(0);} }
        .fade-up { animation: fadeUp 0.35s ease-out; }
      `}</style>

      <div className="grain min-h-screen">
        <div className="bg-[#C9A227]/10 border-b border-[#C9A227]/20 px-6 py-2.5 text-center">
          <span className="text-[11.5px] text-[#F3E9C7]">
            You're testing an early version of Mind. Some features are still being developed — we'd love your feedback to help us improve before the official launch.
          </span>
        </div>
        <header className="border-b border-[#C9A227]/15 px-6 py-5">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[#C9A227]/15 flex items-center justify-center card-edge">
              <Icon className="text-[18px] text-[#C9A227]">🎓</Icon>
            </div>
            <div>
              <div className="font-display font-bold text-[15px] tracking-wide">Mind</div>
              <div className="text-[11px] text-[#8B93A7]">Explain any topic. Test yourself. Know what's likely to come up.</div>
            </div>
          </div>
          <div className="max-w-3xl mx-auto mt-2 text-[11px] text-[#8B93A7]">
            {usage.count >= FREE_DAILY_LIMIT
              ? <span className="text-[#C9A227]">Free explanations used up for today</span>
              : <span>{FREE_DAILY_LIMIT - usage.count} of {FREE_DAILY_LIMIT} free explanations left today</span>}
          </div>
        </header>

        <main className="max-w-3xl mx-auto px-6 py-8">
          {stage === "locked" && (
            <div className="bg-[#111A2B] card-edge rounded-xl p-6 text-center fade-up">
              <div className="w-10 h-10 rounded-full bg-[#C9A227]/15 flex items-center justify-center mx-auto mb-3">
                <Icon className="text-[18px] text-[#C9A227]">🎓</Icon>
              </div>
              <div className="font-display font-semibold text-[16px] text-[#F3E9C7] mb-2">
                You've used your {FREE_DAILY_LIMIT} free explanations this week
              </div>
              <div className="text-[13px] text-[#8B93A7] mb-5">
                Unlock unlimited explanations, quizzes, and likely exam questions for the rest of the semester.
              </div>
              
              <a
                href="https://wa.me/2347016283283text=HiMind"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block bg-[#C9A227] text-[#0B1220] font-semibold px-5 py-2.5 rounded-lg text-[13.5px] hover:bg-[#DDB93A] transition-colors"
              >
                Unlock on WhatsApp
              </a>
              <div className="text-[11px] text-[#5B6376] mt-4">
                Free explanations reset at Midnight.
              </div>
            </div>
          )}

          {stage !== "locked" && (
          <React.Fragment>
          <div className="fade-up">
            <div className="flex items-center justify-between">
              <label className="text-[11px] uppercase tracking-[0.14em] text-[#8B93A7] font-medium">Faculty & subject</label>
              <button
                onClick={() => setShowFacultyPicker((v) => !v)}
                className="text-[11.5px] text-[#C9A227] flex items-center gap-1"
              >
                {faculty} <Icon className={`text-[13px] transition-transform ${showFacultyPicker ? "rotate-180" : ""}`}>▾</Icon>
              </button>
            </div>

            {showFacultyPicker && (
              <div className="flex flex-wrap gap-1.5 mt-2 mb-2 p-2 bg-[#0E1626] rounded-lg card-edge">
                {Object.keys(FACULTIES).map((f) => (
                  <button
                    key={f}
                    onClick={() => { setFaculty(f); setSubject(FACULTIES[f][0]); setShowFacultyPicker(false); }}
                    className={`px-2.5 py-1 rounded-full text-[11.5px] ${faculty === f ? "bg-[#C9A227] text-[#0B1220] font-medium" : "text-[#8B93A7] hover:text-[#E8EAF2]"}`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 mt-2 mb-5">
              {FACULTIES[faculty].map((s) => (
                <button
                  key={s}
                  onClick={() => setSubject(s)}
                  className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium transition-colors ${
                    subject === s ? "bg-[#C9A227] text-[#0B1220]" : "bg-[#141D30] text-[#B7BECC] card-edge hover:bg-[#1A2438]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <label className="text-[11px] uppercase tracking-[0.14em] text-[#8B93A7] font-medium">Topic</label>
            <div className="mt-2 flex gap-2">
              <input
                ref={inputRef}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleExplain()}
                placeholder={`e.g. ${SAMPLE_TOPICS[subject]?.[0] || "type any topic in " + subject}`}
                className="flex-1 bg-[#141D30] card-edge rounded-lg px-4 py-3 text-[14px] placeholder:text-[#5B6376] outline-none focus:ring-1 focus:ring-[#C9A227]/60"
              />
              <button
                onClick={handleExplain}
                disabled={!topic.trim() || stage === "explaining"}
                className="shrink-0 bg-[#C9A227] disabled:bg-[#3A3F2E] disabled:text-[#7A7E6E] text-[#0B1220] font-semibold px-5 rounded-lg text-[13.5px] flex items-center gap-2 hover:bg-[#DDB93A] transition-colors"
              >
                {stage === "explaining" ? <Icon spin className="text-[15px]">⟳</Icon> : <Icon className="text-[15px]">✨</Icon>}
                Explain
              </button>
            </div>

            {SAMPLE_TOPICS[subject] && (
              <div className="flex flex-wrap gap-2 mt-3">
                {SAMPLE_TOPICS[subject].map((t) => (
                  <button
                    key={t}
                    onClick={() => setTopic(t)}
                    className="text-[12px] text-[#8B93A7] hover:text-[#C9A227] transition-colors underline decoration-dotted underline-offset-4"
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}

            {error && <div className="mt-3 text-[13px] text-[#E8734A]">{error}</div>}
          </div>

          {(stage === "explaining" || stage === "explained") && (
            <div className="mt-8 relative fade-up">
              <div className="relative bg-[#111A2B] card-edge rounded-xl p-6 pt-8 tab-notch overflow-hidden">
                <div className="absolute top-3 right-4 text-[10px] uppercase tracking-[0.14em] text-[#C9A227]/70 font-medium">
                  {subject}
                </div>
                <div className="font-display font-bold text-[18px] mb-3 text-[#F3E9C7]">{topic}</div>
                {stage === "explaining" ? (
                  <div className="flex items-center gap-2 text-[#8B93A7] text-[14px] py-4">
                    <Icon spin className="text-[16px]">⟳</Icon>
                    Working through it...
                  </div>
                ) : (
                  <div className="text-[14px] leading-[1.7] text-[#C7CCDA] whitespace-pre-line">{explanation}</div>
                )}
              </div>

              {stage === "explained" && (
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <button
                    onClick={handleQuiz}
                    className="bg-[#141D30] card-edge hover:bg-[#1A2438] transition-colors rounded-lg py-3 text-[13px] font-semibold flex items-center justify-center gap-2 text-[#F3E9C7]"
                  >
                    <Icon className="text-[15px] text-[#C9A227]">📘</Icon>
                    Practice MCQs
                  </button>
                  <button
                    onClick={handleLikely}
                    className="bg-[#141D30] card-edge hover:bg-[#1A2438] transition-colors rounded-lg py-3 text-[13px] font-semibold flex items-center justify-center gap-2 text-[#F3E9C7]"
                  >
                    <Icon className="text-[15px] text-[#C9A227]">❓</Icon>
                    Likely exam questions
                  </button>
                </div>
              )}
            </div>
          )}

          {panelLoading && (
            <div className="mt-6 flex items-center gap-2 text-[#8B93A7] text-[14px] fade-up">
              <Icon spin className="text-[16px]">⟳</Icon>
              {panel === "mcq" ? "Building your practice questions..." : "Predicting likely exam questions..."}
            </div>
          )}

          {panel === "mcq" && quiz && !panelLoading && (
            <div className="mt-6 space-y-4 fade-up">
              <div className="flex items-center justify-between">
                <div className="font-display font-semibold text-[15px] text-[#F3E9C7]">Practice questions</div>
                {allAnswered && (
                  <div className="text-[13px] text-[#8B93A7]">
                    Score: <span className="text-[#C9A227] font-semibold">{score}/{quiz.length}</span>
                  </div>
                )}
              </div>

              {quiz.map((q, qi) => (
                <div key={qi} className="bg-[#111A2B] card-edge rounded-xl p-5">
                  <div className="text-[14px] font-medium text-[#E8EAF2] mb-3">{qi + 1}. {q.question}</div>
                  <div className="space-y-2">
                    {q.options.map((opt, oi) => {
                      const isSelected = answers[qi] === oi;
                      const isCorrect = oi === q.correctIndex;
                      const showState = revealed[qi];
                      let style = "bg-[#141D30] card-edge text-[#C7CCDA] hover:bg-[#1A2438]";
                      if (showState && isCorrect) style = "bg-[#1E3A2A] border border-[#3F9A63] text-[#B7E8C9]";
                      else if (showState && isSelected && !isCorrect) style = "bg-[#3A1E20] border border-[#B84A4A] text-[#F0B9B9]";
                      return (
                        <button
                          key={oi}
                          onClick={() => selectAnswer(qi, oi)}
                          disabled={showState}
                          className={`w-full text-left px-4 py-2.5 rounded-lg text-[13.5px] flex items-center justify-between transition-colors ${style}`}
                        >
                          <span>{opt}</span>
                          {showState && isCorrect && <Icon className="text-[15px] text-[#3F9A63] shrink-0 ml-2">✅</Icon>}
                          {showState && isSelected && !isCorrect && <Icon className="text-[15px] text-[#B84A4A] shrink-0 ml-2">❌</Icon>}
                        </button>
                      );
                    })}
                  </div>
                  {revealed[qi] && (
                    <div className="mt-3 text-[12.5px] text-[#8B93A7] flex items-start gap-1.5">
                      <Icon className="text-[13px] text-[#C9A227] shrink-0 mt-0.5">›</Icon>
                      {q.explanation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {panel === "likely" && likely && !panelLoading && (
            <div className="mt-6 space-y-4 fade-up">
              <div className="font-display font-semibold text-[15px] text-[#F3E9C7]">Likely exam questions</div>
              <div className="text-[12px] text-[#8B93A7] -mt-2">Predicted from how this topic is typically tested in Nigerian university exams. Tap a question to see the key points a strong answer should cover.</div>

              {likely.map((q, i) => (
                <button
                  key={i}
                  onClick={() => toggleLikelyReveal(i)}
                  className="w-full text-left bg-[#111A2B] card-edge rounded-xl p-5 block"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-[14px] font-medium text-[#E8EAF2]">{i + 1}. {q.question}</div>
                    <div className="shrink-0 text-[10.5px] uppercase tracking-wide text-[#C9A227]/80 bg-[#C9A227]/10 rounded-full px-2 py-1">{q.marks}</div>
                  </div>
                  {likelyRevealed[i] ? (
                    <ul className="mt-3 space-y-1.5">
                      {q.keyPoints.map((kp, ki) => (
                        <li key={ki} className="text-[13px] text-[#C7CCDA] flex items-start gap-2">
                          <span className="text-[#C9A227] mt-1">•</span>
                          <span>{kp}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="mt-2 text-[12px] text-[#8B93A7] flex items-center gap-1.5">
                      <Icon className="text-[12px]">👁</Icon>
                      Tap to see what a strong answer covers
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          {stage === "explained" && (panel === null || (panel === "mcq" && allAnswered) || (panel === "likely" && likely)) && !panelLoading && (
            <button
              onClick={reset}
              className="w-full bg-[#141D30] card-edge hover:bg-[#1A2438] transition-colors rounded-lg py-3 text-[13.5px] font-semibold flex items-center justify-center gap-2 text-[#F3E9C7] mt-6"
            >
              <Icon className="text-[15px] text-[#C9A227]">↺</Icon>
              Study another topic
           Study another topic
            </button>
          )}
          </React.Fragment>
          )}
        </main>
      </div>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<StudyCompanion />);