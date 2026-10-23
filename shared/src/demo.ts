import { ResumeDocumentSchema, type ResumeDocument } from './schema/resume';

/** Sample data for development, demos and tests. Entirely fictional. */
export const DEMO_RESUME: ResumeDocument = ResumeDocumentSchema.parse({
  personal: {
    name: 'Alex Kumar',
    headline: 'Software Engineer',
    email: 'alex.kumar@example.com',
    phone: '+91 98765 43210',
    location: 'Chennai, India',
    linkedin: 'https://linkedin.com/in/alexkumar-demo',
    github: 'https://github.com/alexkumar-demo',
    portfolio: '',
  },
  summary: 'Computer science student interested in AI.',
  experience: [
    {
      id: 'exp_xyz',
      company: 'XYZ Technologies',
      role: 'Software Engineering Intern',
      location: 'Chennai, India',
      startDate: 'Jan 2025',
      endDate: 'Jun 2025',
      current: false,
      bullets: [
        'Worked on machine learning models.',
        'Responsible for maintaining REST APIs built with Node.js and PostgreSQL.',
        'Helped with website development.',
        'Developed a React dashboard used by the analytics team to track weekly KPIs.',
        'Developed Python scripts to clean data.',
      ],
    },
    {
      id: 'exp_campus',
      company: 'Campus Tech Club',
      role: 'Web Developer (Volunteer)',
      location: 'Chennai, India',
      startDate: 'Aug 2023',
      endDate: 'Dec 2024',
      current: false,
      bullets: ['Developed the club website using React and Tailwind CSS.', 'Developed event registration forms.'],
    },
  ],
  education: [
    {
      id: 'edu_1',
      institution: 'Example Institute of Technology',
      degree: 'B.Tech',
      field: 'Computer Science and Engineering',
      location: 'Chennai, India',
      startDate: '2022',
      endDate: '2026',
      gpa: '8.4/10',
      details: [],
    },
  ],
  skills: {
    technical: ['Python', 'JavaScript', 'React', 'Node.js', 'SQL', 'Machine Learning'],
    tools: ['Git', 'GitHub', 'Postman', 'Git'],
    softSkills: ['Communication', 'Teamwork'],
  },
  projects: [
    {
      id: 'proj_resume',
      name: 'AI Resume Analyzer',
      description: 'Web app that scores resumes against job descriptions.',
      technologies: ['Python', 'FastAPI', 'React', 'scikit-learn'],
      link: '',
      bullets: ['Built a FastAPI backend that extracts keywords from resumes and job descriptions using scikit-learn TF-IDF.', 'Made a React frontend for uploading resumes.'],
    },
    {
      id: 'proj_shop',
      name: 'E-commerce Platform',
      description: 'Full-stack store with cart, checkout and admin panel.',
      technologies: ['React', 'Node.js', 'Express', 'MongoDB'],
      link: '',
      bullets: ['Implemented cart and checkout flows with Express.js and MongoDB.', 'Did testing of the payment module.'],
    },
  ],
  certifications: [{ id: 'cert_1', name: 'Machine Learning Specialization', issuer: 'Coursera', date: '2024', url: '' }],
  achievements: [{ id: 'ach_1', text: 'Finalist, college hackathon (2024) — built a crop-price forecasting tool in 24 hours.' }],
  publications: [],
  volunteering: [],
  layout: { template: 'modern', paper: 'A4' },
});

export const DEMO_JOBS = [
  {
    company: 'Nimbus Analytics',
    role: 'Machine Learning Engineer',
    description: `Machine Learning Engineer
Nimbus Analytics — Bengaluru (Hybrid)

About the role
We are looking for a Machine Learning Engineer with 1-3 years of experience to build and deploy ML systems that power our forecasting products.

Responsibilities:
- Build ML pipelines for training and evaluating models on large datasets
- Deploy models to production using Docker and AWS
- Analyze datasets and communicate findings to stakeholders
- Collaborate with engineering teams to integrate models via REST APIs
- Monitor model performance and retrain as needed

Requirements:
- Strong proficiency in Python and SQL
- Experience with PyTorch or TensorFlow and scikit-learn
- Solid understanding of machine learning fundamentals and statistics
- Experience with Git and CI/CD
- Bachelor's degree in Computer Science or a related field

Nice to have:
- Experience with Docker and Kubernetes
- Familiarity with AWS SageMaker or Google Cloud
- Experience with MLflow
- Strong communication skills

Benefits:
Flexible hours, learning budget, health insurance.`,
  },
  {
    company: 'BrightCart',
    role: 'Data Analyst',
    description: `Data Analyst — BrightCart (Chennai)

What you'll do
- Analyze sales and customer data to identify trends and opportunities
- Build and maintain dashboards in Power BI and Tableau
- Write complex SQL queries against our PostgreSQL warehouse
- Partner with marketing and operations stakeholders to define KPIs
- Run A/B tests and present results to leadership

What we're looking for
- 0-2 years of experience in data analysis
- Strong SQL and Excel skills
- Experience with Python (Pandas, NumPy) for data cleaning
- Experience with Power BI or Tableau
- Strong communication and attention to detail

Preferred
- Knowledge of statistics and A/B testing
- Google Data Analytics Certificate`,
  },
  {
    company: 'Lumen Labs',
    role: 'Frontend Developer',
    description: `Frontend Developer (React)

Responsibilities
- Develop responsive web applications with React and TypeScript
- Build reusable UI components and maintain our design system
- Integrate REST APIs and GraphQL endpoints
- Write unit tests with Jest and end-to-end tests with Cypress
- Optimize performance and accessibility (WCAG)

Requirements
- 1+ years of experience building React applications
- Strong JavaScript, TypeScript, HTML and CSS
- Experience with Tailwind CSS or similar
- Experience with Git and code review workflows

Bonus
- Next.js experience
- Figma`,
  },
];
