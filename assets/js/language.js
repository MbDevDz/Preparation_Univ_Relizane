const languageNames = { en: 'English', fr: 'Français', ar: 'العربية' };
const languageLocales = { en: 'en-US', fr: 'fr-FR', ar: 'ar-SA' };
const translations = {
  'Université de Relizane': { en: 'Relizane University', fr: 'Université de Relizane', ar: 'جامعة غليزان' },
  'Préparation aux examens et concours': { en: 'Exam and competition preparation', fr: 'Préparation aux examens et concours', ar: 'التحضير للامتحانات والمسابقات' },
  'Portail de préparation': { en: 'Preparation portal', fr: 'Portail de préparation', ar: 'بوابة التحضير' },
  "Département d'informatique": { en: 'Department of Computer Science', fr: "Département d'informatique", ar: 'قسم الإعلام الآلي' },
  'Faculté des sciences et technologies': { en: 'Faculty of Science and Technology', fr: 'Faculté des sciences et technologies', ar: 'كلية العلوم والتكنولوجيا' },
  "Département d'informatique · Faculté des sciences et technologies": { en: 'Department of Computer Science · Faculty of Science and Technology', fr: "Département d'informatique · Faculté des sciences et technologies", ar: 'قسم الإعلام الآلي · كلية العلوم والتكنولوجيا' },
  'Retour au site visiteurs': { en: 'Back to visitor site', fr: 'Retour au site visiteurs', ar: 'العودة إلى موقع الزوار' },
  '← Espace visiteurs': { en: '← Visitor area', fr: '← Espace visiteurs', ar: '← فضاء الزوار' },
  'Accueil, Université de Relizane': { en: 'Home, Relizane University', fr: 'Accueil, Université de Relizane', ar: 'الرئيسية، جامعة غليزان' },
  'Département d’informatique · Faculté des sciences et technologies': { en: 'Department of Computer Science · Faculty of Science and Technology', fr: 'Département d’informatique · Faculté des sciences et technologies', ar: 'قسم الإعلام الآلي · كلية العلوم والتكنولوجيا' },
  'Menu': { en: 'Menu', fr: 'Menu', ar: 'القائمة' },
  'Select language': { en: 'Select language', fr: 'Choisir la langue', ar: 'اختر اللغة' },
  'Navigation principale': { en: 'Main navigation', fr: 'Navigation principale', ar: 'التنقل الرئيسي' },
  'Aller au contenu': { en: 'Skip to content', fr: 'Aller au contenu', ar: 'انتقل إلى المحتوى' },
  'Language': { en: 'Language', fr: 'Langue', ar: 'اللغة' },
  "Département d'informatique et Faculté des sciences et technologies": { en: 'Department of Computer Science and Faculty of Science and Technology', fr: "Département d'informatique et Faculté des sciences et technologies", ar: 'قسم الإعلام الآلي وكلية العلوم والتكنولوجيا' },
  "Département d'informatique de l'Université de Relizane": { en: 'Department of Computer Science at Relizane University', fr: "Département d'informatique de l'Université de Relizane", ar: 'قسم الإعلام الآلي بجامعة غليزان' },
  'Département d’informatique': { en: 'Department of Computer Science', fr: 'Département d’informatique', ar: 'قسم الإعلام الآلي' },
  'Faculté des sciences et technologies': { en: 'Faculty of Science and Technology', fr: 'Faculté des sciences et technologies', ar: 'كلية العلوم والتكنولوجيا' },
  'Accueil': { en: 'Home', fr: 'Accueil', ar: 'الرئيسية' },
  'Matières': { en: 'Courses', fr: 'Matières', ar: 'المواد' },
  'Annales': { en: 'Past papers', fr: 'Annales', ar: 'الامتحانات السابقة' },
  'Vidéos': { en: 'Videos', fr: 'Vidéos', ar: 'الفيديوهات' },
  "Accès réservé": { en: 'Admin access', fr: 'Accès réservé', ar: 'دخول الإدارة' },
  "Département d'informatique · Faculté des sciences et technologies": { en: 'Department of Computer Science · Faculty of Science and Technology', fr: "Département d'informatique · Faculté des sciences et technologies", ar: 'قسم الإعلام الآلي · كلية العلوم والتكنولوجيا' },
  'Votre parcours.': { en: 'Your journey.', fr: 'Votre parcours.', ar: 'مسارك الدراسي.' },
  'Votre réussite.': { en: 'Your success.', fr: 'Votre réussite.', ar: 'نجاحك.' },
  'Votre parcours. Votre réussite.': { en: 'Your journey. Your success.', fr: 'Votre parcours. Votre réussite.', ar: 'مسارك الدراسي. نجاحك.' },
  'Cours, annales et vidéos pour accompagner les étudiants en informatique dans leur préparation aux examens et concours.': { en: 'Courses, past papers and videos to help computer science students prepare for exams and competitions.', fr: 'Cours, annales et vidéos pour accompagner les étudiants en informatique dans leur préparation aux examens et concours.', ar: 'دروس وامتحانات سابقة وفيديوهات لمساعدة طلبة الإعلام الآلي على التحضير للامتحانات والمسابقات.' },
  'Choisir mon parcours': { en: 'Choose my program', fr: 'Choisir mon parcours', ar: 'اختر مساري' },
  'Types de ressources disponibles': { en: 'Available resource types', fr: 'Types de ressources disponibles', ar: 'أنواع الموارد المتاحة' },
  'La bonne ressource': { en: 'The right resource', fr: 'La bonne ressource', ar: 'المورد المناسب' },
  'au bon niveau.': { en: 'for your level.', fr: 'au bon niveau.', ar: 'للمستوى المناسب.' },
  "Formations en informatique": { en: 'Computer science programs', fr: 'Formations en informatique', ar: 'مسارات الإعلام الآلي' },
  'Choisir un parcours': { en: 'Choose a program', fr: 'Choisir un parcours', ar: 'اختر مساراً' },
  'Les ressources sont consultables sans compte.': { en: 'Resources are available without an account.', fr: 'Les ressources sont consultables sans compte.', ar: 'الموارد متاحة دون حساب.' },
  'ressource consultable sans compte.': { en: 'resource available without an account.', fr: 'ressource consultable sans compte.', ar: 'مورد متاح دون حساب.' },
  'ressources consultables sans compte.': { en: 'resources available without an account.', fr: 'ressources consultables sans compte.', ar: 'موارد متاحة دون حساب.' },
  'Licence 1 · Semestres 1 et 2': { en: 'Bachelor 1 · Semesters 1 and 2', fr: 'Licence 1 · Semestres 1 et 2', ar: 'السنة 1 · السداسيان 1 و2' },
  'Tronc commun Mathématiques + Informatique': { en: 'Common core: Mathematics + Computer Science', fr: 'Tronc commun Mathématiques + Informatique', ar: 'جذع مشترك: رياضيات وإعلام آلي' },
  'Licence 2 · Semestres 1 et 2': { en: 'Bachelor 2 · Semesters 1 and 2', fr: 'Licence 2 · Semestres 1 et 2', ar: 'السنة 2 · السداسيان 1 و2' },
  'Licence 3 · Semestres 1 et 2': { en: 'Bachelor 3 · Semesters 1 and 2', fr: 'Licence 3 · Semestres 1 et 2', ar: 'السنة 3 · السداسيان 1 و2' },
  'Systèmes informatiques': { en: 'Computer Systems', fr: 'Systèmes informatiques', ar: 'أنظمة المعلوماتية' },
  'Master 1 · Semestres 1 et 2': { en: 'Master 1 · Semesters 1 and 2', fr: 'Master 1 · Semestres 1 et 2', ar: 'ماستر 1 · السداسيان 1 و2' },
  'Master 2 · Semestres 1 et 2': { en: 'Master 2 · Semesters 1 and 2', fr: 'Master 2 · Semestres 1 et 2', ar: 'ماستر 2 · السداسيان 1 و2' },
  'Intelligence artificielle (IA)': { en: 'Artificial Intelligence (AI)', fr: 'Intelligence artificielle (IA)', ar: 'الذكاء الاصطناعي' },
  'Parcourir par format': { en: 'Browse by format', fr: 'Parcourir par format', ar: 'تصفح حسب النوع' },
  'Bibliothèque': { en: 'Library', fr: 'Bibliothèque', ar: 'المكتبة' },
  'Cours et supports de révision': { en: 'Courses and revision materials', fr: 'Cours et supports de révision', ar: 'الدروس ومواد المراجعة' },
  "Sujets pour s'entraîner": { en: 'Practice with past papers', fr: "Sujets pour s'entraîner", ar: 'مواضيع للتدرب' },
  'Explications et cours filmés': { en: 'Explanations and recorded lessons', fr: 'Explications et cours filmés', ar: 'شروحات ودروس مسجلة' },
  'À consulter': { en: 'Explore', fr: 'À consulter', ar: 'للاطلاع' },
  'Ressources disponibles': { en: 'Available resources', fr: 'Ressources disponibles', ar: 'الموارد المتاحة' },
  'Voir les matières': { en: 'Browse courses', fr: 'Voir les matières', ar: 'تصفح المواد' },
  'Vous préparez un concours ? Consultez les annales et les ressources de votre parcours pour organiser vos révisions.': { en: 'Preparing for an entrance competition? Use past papers and program resources to plan your revision.', fr: 'Vous préparez un concours ? Consultez les annales et les ressources de votre parcours pour organiser vos révisions.', ar: 'تستعد لمسابقة؟ تصفح الامتحانات السابقة وموارد مسارك لتنظيم مراجعتك.' },
  'Voir les annales': { en: 'Browse past papers', fr: 'Voir les annales', ar: 'تصفح الامتحانات السابقة' },
  '←': { en: '←', fr: '←', ar: '←' },
  'Accueil': { en: 'Home', fr: 'Accueil', ar: 'الرئيسية' },
  'Cours': { en: 'Course', fr: 'Cours', ar: 'درس' },
  'Matière': { en: 'Course', fr: 'Matière', ar: 'مادة' },
  'Annale': { en: 'Past paper', fr: 'Annale', ar: 'امتحان سابق' },
  'Ressource': { en: 'Resource', fr: 'Ressource', ar: 'مورد' },
  'Parcours non précisé': { en: 'Program not specified', fr: 'Parcours non précisé', ar: 'المسار غير محدد' },
  'Semestre 1': { en: 'Semester 1', fr: 'Semestre 1', ar: 'السداسي الأول' },
  'Semestre 2': { en: 'Semester 2', fr: 'Semestre 2', ar: 'السداسي الثاني' },
  'Semestre non précisé': { en: 'Semester not specified', fr: 'Semestre non précisé', ar: 'السداسي غير محدد' },
  'Ouvrir le PDF': { en: 'Open PDF', fr: 'Ouvrir le PDF', ar: 'فتح ملف PDF' },
  'Télécharger la vidéo': { en: 'Download video', fr: 'Télécharger la vidéo', ar: 'تنزيل الفيديو' },
  'Télécharger le document': { en: 'Download document', fr: 'Télécharger le document', ar: 'تنزيل المستند' },
  'Cette rubrique sera bientôt enrichie.': { en: 'This section will be updated soon.', fr: 'Cette rubrique sera bientôt enrichie.', ar: 'سيتم إثراء هذا القسم قريباً.' },
  'Aucun résultat pour cette recherche.': { en: 'No results for this search.', fr: 'Aucun résultat pour cette recherche.', ar: 'لا توجد نتائج لهذا البحث.' },
  'Les nouvelles ressources apparaîtront ici dès leur publication.': { en: 'New resources will appear here when published.', fr: 'Les nouvelles ressources apparaîtront ici dès leur publication.', ar: 'ستظهر الموارد الجديدة هنا عند نشرها.' },
  'Accueil': { en: 'Home', fr: 'Accueil', ar: 'الرئيسية' },
  'Bibliothèque · Cours': { en: 'Library · Courses', fr: 'Bibliothèque · Cours', ar: 'المكتبة · الدروس' },
  'Sujets et documents pour vous entraîner aux examens et concours.': { en: 'Past papers and documents to practice for exams and competitions.', fr: 'Sujets et documents pour vous entraîner aux examens et concours.', ar: 'مواضيع ووثائق للتدرب للامتحانات والمسابقات.' },
  'Retrouvez les cours filmés et les explications en format MP4.': { en: 'Find recorded lessons and explanations in MP4 format.', fr: 'Retrouvez les cours filmés et les explications en format MP4.', ar: 'اكتشف الدروس المسجلة والشروحات بصيغة MP4.' },
  'Cours et supports de révision classés par niveau et spécialité.': { en: 'Courses and revision materials organized by level and program.', fr: 'Cours et supports de révision classés par niveau et spécialité.', ar: 'دروس ومواد مراجعة مرتبة حسب المستوى والتخصص.' },
  'Rechercher dans les matières': { en: 'Search courses', fr: 'Rechercher dans les matières', ar: 'ابحث في المواد' },
  'Rechercher dans les annales': { en: 'Search past papers', fr: 'Rechercher dans les annales', ar: 'ابحث في الامتحانات السابقة' },
  'Rechercher dans les vidéos': { en: 'Search videos', fr: 'Rechercher dans les vidéos', ar: 'ابحث في الفيديوهات' },
  'Rechercher un cours…': { en: 'Search for a course…', fr: 'Rechercher un cours…', ar: 'ابحث عن درس…' },
  'Rechercher un sujet…': { en: 'Search for a paper…', fr: 'Rechercher un sujet…', ar: 'ابحث عن موضوع…' },
  'Rechercher une vidéo…': { en: 'Search for a video…', fr: 'Rechercher une vidéo…', ar: 'ابحث عن فيديو…' },
  'Filtrer par parcours': { en: 'Filter by program', fr: 'Filtrer par parcours', ar: 'تصفية حسب المسار' },
  'Tous les parcours': { en: 'All programs', fr: 'Tous les parcours', ar: 'كل المسارات' },
  'L1 · Tronc commun Mathématiques + Informatique': { en: 'Year 1 · Mathematics + Computer Science common core', fr: 'L1 · Tronc commun Mathématiques + Informatique', ar: 'السنة 1 · جذع مشترك رياضيات وإعلام آلي' },
  'L2 · Systèmes informatiques': { en: 'Year 2 · Computer Systems', fr: 'L2 · Systèmes informatiques', ar: 'السنة 2 · أنظمة المعلوماتية' },
  'L3 · Systèmes informatiques': { en: 'Year 3 · Computer Systems', fr: 'L3 · Systèmes informatiques', ar: 'السنة 3 · أنظمة المعلوماتية' },
  'M1 · Intelligence artificielle': { en: 'Master 1 · Artificial Intelligence', fr: 'M1 · Intelligence artificielle', ar: 'ماستر 1 · الذكاء الاصطناعي' },
  'M2 · Intelligence artificielle': { en: 'Master 2 · Artificial Intelligence', fr: 'M2 · Intelligence artificielle', ar: 'ماستر 2 · الذكاء الاصطناعي' },
  'Filtrer par semestre': { en: 'Filter by semester', fr: 'Filtrer par semestre', ar: 'تصفية حسب السداسي' },
  'Tous les semestres': { en: 'All semesters', fr: 'Tous les semestres', ar: 'كل الفصول' },
  'ressource': { en: 'resource', fr: 'ressource', ar: 'مورد' },
  'ressources': { en: 'resources', fr: 'ressources', ar: 'موارد' },
  'Matière': { en: 'Course', fr: 'Matière', ar: 'مادة' },
  'Annale': { en: 'Past paper', fr: 'Annale', ar: 'امتحان سابق' },
  'Vidéo': { en: 'Video', fr: 'Vidéo', ar: 'فيديو' },
  'FICHIER': { en: 'FILE', fr: 'FICHIER', ar: 'ملف' },
  'WORD': { en: 'WORD', fr: 'WORD', ar: 'وورد' },
  'Bienvenue': { en: 'Welcome', fr: 'Bienvenue', ar: 'مرحباً' },
  'La bibliothèque,': { en: 'The library,', fr: 'La bibliothèque,', ar: 'المكتبة،' },
  'bien organisée.': { en: 'well organized.', fr: 'bien organisée.', ar: 'منظمة جيداً.' },
  'Connectez-vous pour gérer les cours, travaux dirigés, travaux pratiques et examens.': { en: 'Sign in to manage courses, tutorials, practical work and exams.', fr: 'Connectez-vous pour gérer les cours, travaux dirigés, travaux pratiques et examens.', ar: 'سجل الدخول لإدارة الدروس والأعمال الموجهة والتطبيقية والامتحانات.' },
  'Votre assistant de bibliothèque': { en: 'Your library assistant', fr: 'Votre assistant de bibliothèque', ar: 'مساعد المكتبة الخاص بك' },
  'ACCÈS ADMINISTRATEUR': { en: 'ADMIN ACCESS', fr: 'ACCÈS ADMINISTRATEUR', ar: 'دخول الإدارة' },
  'Entrez vos identifiants pour continuer.': { en: 'Enter your credentials to continue.', fr: 'Entrez vos identifiants pour continuer.', ar: 'أدخل بيانات الدخول للمتابعة.' },
  "Nom d'utilisateur": { en: 'Username', fr: "Nom d'utilisateur", ar: 'اسم المستخدم' },
  'Mot de passe': { en: 'Password', fr: 'Mot de passe', ar: 'كلمة المرور' },
  "Votre nom d'utilisateur": { en: 'Your username', fr: "Votre nom d'utilisateur", ar: 'اسم المستخدم' },
  'Votre mot de passe': { en: 'Your password', fr: 'Votre mot de passe', ar: 'كلمة المرور' },
  'Afficher le mot de passe': { en: 'Show password', fr: 'Afficher le mot de passe', ar: 'إظهار كلمة المرور' },
  'Masquer le mot de passe': { en: 'Hide password', fr: 'Masquer le mot de passe', ar: 'إخفاء كلمة المرور' },
  'Se connecter': { en: 'Sign in', fr: 'Se connecter', ar: 'تسجيل الدخول' },
  'Vérification…': { en: 'Checking…', fr: 'Vérification…', ar: 'جارٍ التحقق…' },
  'Connexion locale sécurisée': { en: 'Secure local connection', fr: 'Connexion locale sécurisée', ar: 'اتصال محلي آمن' },
  'Espace de gestion': { en: 'Management area', fr: 'Espace de gestion', ar: 'فضاء الإدارة' },
  'Connexion admin | Université de Relizane': { en: 'Admin sign-in | Relizane University', fr: 'Connexion admin | Université de Relizane', ar: 'دخول الإدارة | جامعة غليزان' },
  'Matières | Université de Relizane': { en: 'Courses | Relizane University', fr: 'Matières | Université de Relizane', ar: 'المواد | جامعة غليزان' },
  'Annales | Université de Relizane': { en: 'Past papers | Relizane University', fr: 'Annales | Université de Relizane', ar: 'الامتحانات السابقة | جامعة غليزان' },
  'Vidéos | Université de Relizane': { en: 'Videos | Relizane University', fr: 'Vidéos | Université de Relizane', ar: 'الفيديوهات | جامعة غليزان' },
  'Préparation universitaire | Université de Relizane': { en: 'University preparation | Relizane University', fr: 'Préparation universitaire | Université de Relizane', ar: 'التحضير الجامعي | جامعة غليزان' },
  'Administration | Université de Relizane': { en: 'Administration | Relizane University', fr: 'Administration | Université de Relizane', ar: 'الإدارة | جامعة غليزان' },
  'Administration des ressources': { en: 'Resource administration', fr: 'Administration des ressources', ar: 'إدارة الموارد' },
  'Espace séparé · Gestion du catalogue': { en: 'Admin area · Catalogue management', fr: 'Espace séparé · Gestion du catalogue', ar: 'فضاء الإدارة · إدارة الفهرس' },
  'Administration · Université de Relizane': { en: 'Administration · Relizane University', fr: 'Administration · Université de Relizane', ar: 'الإدارة · جامعة غليزان' },
  'Tableau de bord': { en: 'Dashboard', fr: 'Tableau de bord', ar: 'لوحة التحكم' },
  'Suivez la bibliothèque et gérez les ressources de formation.': { en: 'Monitor the library and manage learning resources.', fr: 'Suivez la bibliothèque et gérez les ressources de formation.', ar: 'تابع المكتبة وأدر موارد التعلم.' },
  'Ajouter une ressource': { en: 'Add a resource', fr: 'Ajouter une ressource', ar: 'إضافة مورد' },
  'En un coup d’œil': { en: 'At a glance', fr: 'En un coup d’œil', ar: 'نظرة عامة' },
  'Vue d’ensemble': { en: 'Overview', fr: 'Vue d’ensemble', ar: 'نظرة عامة' },
  'Total ressources': { en: 'Total resources', fr: 'Total ressources', ar: 'إجمالي الموارد' },
  'dans la bibliothèque': { en: 'in the library', fr: 'dans la bibliothèque', ar: 'في المكتبة' },
  'Annales': { en: 'Past papers', fr: 'Annales', ar: 'الامتحانات السابقة' },
  'sujets d’examen': { en: 'exam papers', fr: 'sujets d’examen', ar: 'مواضيع الامتحانات' },
  'cours et supports': { en: 'courses and materials', fr: 'cours et supports', ar: 'دروس وموارد' },
  'cours filmés': { en: 'recorded lessons', fr: 'cours filmés', ar: 'دروس مسجلة' },
  'Ressources par parcours': { en: 'Resources by program', fr: 'Ressources par parcours', ar: 'الموارد حسب المسار' },
  'Ressources par semestre': { en: 'Resources by semester', fr: 'Ressources par semestre', ar: 'الموارد حسب السداسي' },
  'Non précisé': { en: 'Not specified', fr: 'Non précisé', ar: 'غير محدد' },
  'Catalogue': { en: 'Catalogue', fr: 'Catalogue', ar: 'الفهرس' },
  'Ressources publiées': { en: 'Published resources', fr: 'Ressources publiées', ar: 'الموارد المنشورة' },
  '↻ Actualiser': { en: '↻ Refresh', fr: '↻ Actualiser', ar: '↻ تحديث' },
  'Rechercher une ressource': { en: 'Search resources', fr: 'Rechercher une ressource', ar: 'ابحث عن مورد' },
  'Titre, description ou fichier…': { en: 'Title, description or file…', fr: 'Titre, description ou fichier…', ar: 'العنوان أو الوصف أو الملف…' },
  'Filtrer par rubrique': { en: 'Filter by category', fr: 'Filtrer par rubrique', ar: 'تصفية حسب القسم' },
  'Toutes les rubriques': { en: 'All categories', fr: 'Toutes les rubriques', ar: 'كل الأقسام' },
  'Filtrer par type pédagogique': { en: 'Filter by resource type', fr: 'Filtrer par type pédagogique', ar: 'تصفية حسب نوع المورد' },
  'Tous les types': { en: 'All types', fr: 'Tous les types', ar: 'كل الأنواع' },
  'Filtrer par parcours': { en: 'Filter by program', fr: 'Filtrer par parcours', ar: 'تصفية حسب المسار' },
  'Tous les parcours': { en: 'All programs', fr: 'Tous les parcours', ar: 'كل المسارات' },
  'Filtrer par semestre': { en: 'Filter by semester', fr: 'Filtrer par semestre', ar: 'تصفية حسب السداسي' },
  'Tous les semestres': { en: 'All semesters', fr: 'Tous les semestres', ar: 'كل الفصول' },
  'Ressources enregistrées pour le moment.': { en: 'No resources have been saved yet.', fr: 'Ressources enregistrées pour le moment.', ar: 'لا توجد موارد محفوظة حالياً.' },
  'Aucune ressource ne correspond à ces filtres.': { en: 'No resources match these filters.', fr: 'Aucune ressource ne correspond à ces filtres.', ar: 'لا توجد موارد تطابق عوامل التصفية.' },
  'Gestion de la bibliothèque': { en: 'Library management', fr: 'Gestion de la bibliothèque', ar: 'إدارة المكتبة' },
  'Ajoutez un document ou une vidéo et associez-le à sa rubrique et à son parcours.': { en: 'Add a document or video and assign its category and program.', fr: 'Ajoutez un document ou une vidéo et associez-le à sa rubrique et à son parcours.', ar: 'أضف مستنداً أو فيديو واربطه بقسمه ومساره.' },
  'Informations du fichier': { en: 'File information', fr: 'Informations du fichier', ar: 'معلومات الملف' },
  'Les fichiers acceptés sont PDF, Word et MP4.': { en: 'Accepted formats: PDF, Word and MP4.', fr: 'Les fichiers acceptés sont PDF, Word et MP4.', ar: 'الصيغ المقبولة: PDF وWord وMP4.' },
  'Titre affiché': { en: 'Display title', fr: 'Titre affiché', ar: 'العنوان المعروض' },
  'Ex. Analyse numérique — chapitre 1': { en: 'e.g. Numerical analysis — chapter 1', fr: 'Ex. Analyse numérique — chapitre 1', ar: 'مثال: التحليل العددي — الفصل 1' },
  'Rubrique': { en: 'Category', fr: 'Rubrique', ar: 'القسم' },
  'Type de ressource': { en: 'Resource type', fr: 'Type de ressource', ar: 'نوع المورد' },
  'Niveau ou spécialité': { en: 'Level or program', fr: 'Niveau ou spécialité', ar: 'المستوى أو التخصص' },
  'Description': { en: 'Description', fr: 'Description', ar: 'الوصف' },
  '(facultatif)': { en: '(optional)', fr: '(facultatif)', ar: '(اختياري)' },
  'Matière, année ou quelques précisions': { en: 'Subject, year or a few details', fr: 'Matière, année ou quelques précisions', ar: 'المادة أو السنة أو بعض التفاصيل' },
  'Choisir le fichier': { en: 'Choose file', fr: 'Choisir le fichier', ar: 'اختر الملف' },
  'Le fichier est envoyé uniquement au serveur lancé sur cet ordinateur.': { en: 'The file is sent only to the server running on this computer.', fr: 'Le fichier est envoyé uniquement au serveur lancé sur cet ordinateur.', ar: 'يُرسل الملف فقط إلى الخادم المشغل على هذا الحاسوب.' },
  'Enregistrer la ressource': { en: 'Save resource', fr: 'Enregistrer la ressource', ar: 'حفظ المورد' },
  'À savoir': { en: 'Please note', fr: 'À savoir', ar: 'ملاحظة' },
  'Outil local, sans base': { en: 'Local tool, no database', fr: 'Outil local, sans base', ar: 'أداة محلية دون قاعدة بيانات' },
  "Le petit serveur tourne uniquement sur votre ordinateur. Il range le fichier et met le catalogue à jour automatiquement ; aucune base de données n'est utilisée.": { en: 'The small server runs only on your computer. It stores the file and updates the catalogue automatically; no database is used.', fr: "Le petit serveur tourne uniquement sur votre ordinateur. Il range le fichier et met le catalogue à jour automatiquement ; aucune base de données n'est utilisée.", ar: 'يعمل الخادم المحلي على حاسوبك فقط. يحفظ الملف ويحدث الفهرس تلقائياً دون استخدام قاعدة بيانات.' },
  'Ouvrez cette page à l’adresse locale affichée dans le terminal.': { en: 'Open this page at the local address shown in the terminal.', fr: 'Ouvrez cette page à l’adresse locale affichée dans le terminal.', ar: 'افتح هذه الصفحة على العنوان المحلي الظاهر في الطرفية.' },
  "Après les ajouts, publiez les fichiers modifiés sur l'hébergement du site pour les rendre visibles aux visiteurs.": { en: 'After adding resources, publish the updated files to your website hosting so visitors can see them.', fr: "Après les ajouts, publiez les fichiers modifiés sur l'hébergement du site pour les rendre visibles aux visiteurs.", ar: 'بعد الإضافة، انشر الملفات المحدثة على استضافة الموقع لتظهر للزوار.' },
  'Serveur local connecté': { en: 'Local server connected', fr: 'Serveur local connecté', ar: 'الخادم المحلي متصل' },
  'Catalogue actualisé.': { en: 'Catalogue refreshed.', fr: 'Catalogue actualisé.', ar: 'تم تحديث الفهرس.' },
  'Ouvrir ↗': { en: 'Open ↗', fr: 'Ouvrir ↗', ar: 'فتح ↗' },
  'Supprimer': { en: 'Delete', fr: 'Supprimer', ar: 'حذف' },
  'Déconnexion': { en: 'Sign out', fr: 'Déconnexion', ar: 'تسجيل الخروج' },
  'Retour à l’espace visiteurs': { en: 'Back to visitor area', fr: 'Retour à l’espace visiteurs', ar: 'العودة إلى فضاء الزوار' },
  'Bienvenue à l’Université de Relizane': { en: 'Welcome to Relizane University', fr: 'Bienvenue à l’Université de Relizane', ar: 'مرحباً بكم في جامعة غليزان' },
  'Découvrez les ressources du Département d’informatique pour préparer vos cours, examens et semestres.': { en: 'Explore the Computer Science Department resources to prepare for your courses, exams and semesters.', fr: 'Découvrez les ressources du Département d’informatique pour préparer vos cours, examens et semestres.', ar: 'اكتشفوا موارد قسم الإعلام الآلي للتحضير للدروس والامتحانات والفصول الدراسية.' },
  'Assistant de bibliothèque': { en: 'Library assistant', fr: 'Assistant de bibliothèque', ar: 'مساعد المكتبة' },
  'Écouter le message': { en: 'Listen to welcome', fr: 'Écouter le message', ar: 'استمع إلى الترحيب' },
  'Arrêter la lecture': { en: 'Stop speaking', fr: 'Arrêter la lecture', ar: 'إيقاف القراءة' },
  'La synthèse vocale n’est pas disponible dans ce navigateur.': { en: 'Speech is not available in this browser.', fr: 'La synthèse vocale n’est pas disponible dans ce navigateur.', ar: 'القراءة الصوتية غير متاحة في هذا المتصفح.' },
  'Aucune voix arabe n’est installée dans ce navigateur. La lecture a été demandée en arabe; installez une voix arabe dans les paramètres vocaux du système si vous n’entendez rien.': { en: 'No Arabic voice is installed in this browser. Speech was requested in Arabic; install an Arabic system voice if you hear nothing.', fr: 'Aucune voix arabe n’est installée dans ce navigateur. La lecture a été demandée en arabe; installez une voix arabe dans les paramètres vocaux du système si vous n’entendez rien.', ar: 'لا يوجد صوت عربي مثبت في هذا المتصفح. طُلبت القراءة بالعربية؛ ثبّت صوتاً عربياً من إعدادات النظام إذا لم تسمع شيئاً.' },
  'La lecture vocale a échoué. Vérifiez les voix installées dans votre navigateur ou système.': { en: 'Speech failed. Check the voices installed in your browser or operating system.', fr: 'La lecture vocale a échoué. Vérifiez les voix installées dans votre navigateur ou système.', ar: 'تعذرت القراءة الصوتية. تحقق من الأصوات المثبتة في المتصفح أو النظام.' },
  'Ouvrir': { en: 'Open', fr: 'Ouvrir', ar: 'فتح' },
  'Cette action est définitive.': { en: 'This action cannot be undone.', fr: 'Cette action est définitive.', ar: 'لا يمكن التراجع عن هذا الإجراء.' },
  'Ressource supprimée :': { en: 'Resource deleted:', fr: 'Ressource supprimée :', ar: 'تم حذف المورد:' },
  'Lancez le serveur local pour activer les ajouts.': { en: 'Start the local server to enable uploads.', fr: 'Lancez le serveur local pour activer les ajouts.', ar: 'شغّل الخادم المحلي لتفعيل الإضافة.' },
  'Lancez « node admin-server.js » dans le dossier du site.': { en: 'Run “node admin-server.js” in the site folder.', fr: 'Lancez « node admin-server.js » dans le dossier du site.', ar: 'شغّل “node admin-server.js” من مجلد الموقع.' },
  'Connectez-vous au serveur local avant d’ajouter une ressource.': { en: 'Connect to the local server before adding a resource.', fr: 'Connectez-vous au serveur local avant d’ajouter une ressource.', ar: 'اتصل بالخادم المحلي قبل إضافة مورد.' },
  'Choisissez un fichier avant de continuer.': { en: 'Choose a file before continuing.', fr: 'Choisissez un fichier avant de continuer.', ar: 'اختر ملفاً للمتابعة.' },
  'Format non accepté. Choisissez un fichier PDF, DOC, DOCX ou MP4.': { en: 'Unsupported format. Choose a PDF, DOC, DOCX or MP4 file.', fr: 'Format non accepté. Choisissez un fichier PDF, DOC, DOCX ou MP4.', ar: 'صيغة غير مدعومة. اختر ملف PDF أو DOC أو DOCX أو MP4.' },
  'Ce nom de fichier existe déjà dans cette rubrique. Renommez le fichier ou retirez l’entrée existante.': { en: 'A file with this name already exists in this category. Rename it or remove the existing entry.', fr: 'Ce nom de fichier existe déjà dans cette rubrique. Renommez le fichier ou retirez l’entrée existante.', ar: 'يوجد ملف بهذا الاسم في هذا القسم. غيّر الاسم أو احذف الإدخال الحالي.' },
  'Enregistrement du fichier…': { en: 'Saving file…', fr: 'Enregistrement du fichier…', ar: 'جارٍ حفظ الملف…' },
  'Ressource enregistrée dans': { en: 'Resource saved to', fr: 'Ressource enregistrée dans', ar: 'تم حفظ المورد في' },
  'Module': { en: 'Module', fr: 'Module', ar: 'المقياس' },
  'Module non précisé': { en: 'Module not specified', fr: 'Module non précisé', ar: 'المقياس غير محدد' },
  'Compte connecté': { en: 'Signed-in account', fr: 'Compte connecté', ar: 'الحساب المتصل' },
  'Mon profil': { en: 'My profile', fr: 'Mon profil', ar: 'ملفي الشخصي' },
  'Nom complet': { en: 'Full name', fr: 'Nom complet', ar: 'الاسم الكامل' },
  'Âge': { en: 'Age', fr: 'Âge', ar: 'العمر' },
  'NIN': { en: 'National ID number', fr: 'NIN', ar: 'رقم التعريف الوطني' },
  'privé, visible par le principal': { en: 'private, visible to principal only', fr: 'privé, visible par le principal', ar: 'خاص، يراه المدير الرئيسي فقط' },
  'privé': { en: 'private', fr: 'privé', ar: 'خاص' },
  'Nom d’utilisateur': { en: 'Username', fr: 'Nom d’utilisateur', ar: 'اسم المستخدم' },
  'Mot de passe actuel': { en: 'Current password', fr: 'Mot de passe actuel', ar: 'كلمة المرور الحالية' },
  'Requis pour changer identifiant/mot de passe': { en: 'Required to change username/password', fr: 'Requis pour changer identifiant/mot de passe', ar: 'مطلوب لتغيير اسم المستخدم أو كلمة المرور' },
  'Nouveau mot de passe': { en: 'New password', fr: 'Nouveau mot de passe', ar: 'كلمة مرور جديدة' },
  'laisser vide pour ne pas changer': { en: 'leave blank to keep current', fr: 'laisser vide pour ne pas changer', ar: 'اتركه فارغاً للإبقاء على الحالية' },
  'Enregistrer mon profil': { en: 'Save my profile', fr: 'Enregistrer mon profil', ar: 'حفظ ملفي الشخصي' },
  'Administrateur principal · tous les parcours': { en: 'Principal administrator · all programs', fr: 'Administrateur principal · tous les parcours', ar: 'المدير الرئيسي · كل المسارات' },
  'Contrôle principal': { en: 'Principal controls', fr: 'Contrôle principal', ar: 'إدارة المدير الرئيسي' },
  'Administration des accès': { en: 'Access administration', fr: 'Administration des accès', ar: 'إدارة الصلاحيات' },
  'Visiteurs uniques aujourd’hui': { en: 'Unique visitors today', fr: 'Visiteurs uniques aujourd’hui', ar: 'الزوار الفريدون اليوم' },
  'identifiant anonyme local': { en: 'anonymous local ID', fr: 'identifiant anonyme local', ar: 'معرف محلي مجهول' },
  'Visiteurs uniques cumulés': { en: 'Cumulative unique visitors', fr: 'Visiteurs uniques cumulés', ar: 'إجمالي الزوار الفريدين' },
  'depuis activation du compteur': { en: 'since tracking began', fr: 'depuis activation du compteur', ar: 'منذ بدء الإحصاء' },
  'Pages vues aujourd’hui': { en: 'Page views today', fr: 'Pages vues aujourd’hui', ar: 'مشاهدات الصفحات اليوم' },
  'pages publiques': { en: 'public pages', fr: 'pages publiques', ar: 'صفحات عامة' },
  'Accès par parcours': { en: 'Program access slots', fr: 'Accès par parcours', ar: 'صلاحيات المسارات' },
  'Un administrateur de programme par parcours; approbation manuelle.': { en: 'One program administrator per program; approval is manual.', fr: 'Un administrateur de programme par parcours; approbation manuelle.', ar: 'مدير برنامج واحد لكل مسار؛ الموافقة يدوية.' },
  'Créer une demande admin': { en: 'Create admin request', fr: 'Créer une demande admin', ar: 'إنشاء طلب مدير' },
  'Le compte reste bloqué jusqu’à votre approbation.': { en: 'The account stays blocked until you approve it.', fr: 'Le compte reste bloqué jusqu’à votre approbation.', ar: 'يبقى الحساب معطلاً حتى توافق عليه.' },
  'Parcours attribué': { en: 'Assigned program', fr: 'Parcours attribué', ar: 'المسار المخصص' },
  'Sélectionner un parcours disponible': { en: 'Select an available program', fr: 'Sélectionner un parcours disponible', ar: 'اختر مساراً متاحاً' },
  'Mot de passe initial': { en: 'Initial password', fr: 'Mot de passe initial', ar: 'كلمة المرور الأولية' },
  'Créer en attente d’approbation': { en: 'Create pending approval', fr: 'Créer en attente d’approbation', ar: 'إنشاء بانتظار الموافقة' },
  'Traçabilité': { en: 'Audit trail', fr: 'Traçabilité', ar: 'سجل النشاط' },
  'Activité des administrateurs': { en: 'Administrator activity', fr: 'Activité des administrateurs', ar: 'نشاط المسؤولين' },
  'Accès libre': { en: 'Available', fr: 'Accès libre', ar: 'متاح' },
  'En attente': { en: 'Pending', fr: 'En attente', ar: 'قيد الانتظار' },
  'Approuvé': { en: 'Approved', fr: 'Approuvé', ar: 'تمت الموافقة' },
  'Approuver': { en: 'Approve', fr: 'Approuver', ar: 'موافقة' },
  'Refuser': { en: 'Reject', fr: 'Refuser', ar: 'رفض' },
  'Administrateur principal': { en: 'Principal administrator', fr: 'Administrateur principal', ar: 'المدير الرئيسي' },
  'Connexion': { en: 'Sign-in', fr: 'Connexion', ar: 'تسجيل دخول' },
  'Profil modifié': { en: 'Profile updated', fr: 'Profil modifié', ar: 'تم تحديث الملف الشخصي' },
  'Compte admin créé en attente': { en: 'Admin account created (pending)', fr: 'Compte admin créé en attente', ar: 'تم إنشاء حساب مدير (قيد الانتظار)' },
  'Compte admin approuvé': { en: 'Admin account approved', fr: 'Compte admin approuvé', ar: 'تمت الموافقة على حساب المدير' },
  'Demande admin refusée': { en: 'Admin request rejected', fr: 'Demande admin refusée', ar: 'تم رفض طلب المدير' },
  'Ressource ajoutée': { en: 'Resource added', fr: 'Ressource ajoutée', ar: 'تمت إضافة مورد' },
  'Ressource supprimée': { en: 'Resource deleted', fr: 'Ressource supprimée', ar: 'تم حذف مورد' },
  'Aucune activité enregistrée pour le moment.': { en: 'No activity recorded yet.', fr: 'Aucune activité enregistrée pour le moment.', ar: 'لا يوجد نشاط مسجل حالياً.' },
  'Administrateur approuvé.': { en: 'Administrator approved.', fr: 'Administrateur approuvé.', ar: 'تمت الموافقة على المدير.' },
  'Demande refusée.': { en: 'Request rejected.', fr: 'Demande refusée.', ar: 'تم رفض الطلب.' },
  'Profil mis à jour.': { en: 'Profile updated.', fr: 'Profil mis à jour.', ar: 'تم تحديث الملف الشخصي.' },
  'Création de la demande…': { en: 'Creating request…', fr: 'Création de la demande…', ar: 'جارٍ إنشاء الطلب…' },
  'Demande créée; approbation requise.': { en: 'Request created; principal approval required.', fr: 'Demande créée; approbation requise.', ar: 'تم إنشاء الطلب؛ موافقة المدير الرئيسي مطلوبة.' },
  'Impossible de modifier ce compte.': { en: 'Unable to update this account.', fr: 'Impossible de modifier ce compte.', ar: 'تعذر تحديث هذا الحساب.' },
  'Impossible d’enregistrer le profil.': { en: 'Unable to save profile.', fr: 'Impossible d’enregistrer le profil.', ar: 'تعذر حفظ الملف الشخصي.' },
  'Visiteurs': { en: 'Visitors', fr: 'Visiteurs', ar: 'الزوار' },
  'Impossible de charger le catalogue local.': { en: 'Unable to load the local catalogue.', fr: 'Impossible de charger le catalogue local.', ar: 'تعذر تحميل الفهرس المحلي.' },
  'Le catalogue reçu est invalide.': { en: 'The received catalogue is invalid.', fr: 'Le catalogue reçu est invalide.', ar: 'الفهرس المستلم غير صالح.' },
  'Aucune ressource enregistrée pour le moment.': { en: 'No resources have been saved yet.', fr: 'Aucune ressource enregistrée pour le moment.', ar: 'لا توجد موارد محفوظة حالياً.' },
  'ressource': { en: 'resource', fr: 'ressource', ar: 'مورد' },
  'ressources': { en: 'resources', fr: 'ressources', ar: 'موارد' },
  'Connexion impossible. Vérifiez vos identifiants.': { en: 'Sign-in failed. Check your credentials.', fr: 'Connexion impossible. Vérifiez vos identifiants.', ar: 'تعذر تسجيل الدخول. تحقق من بياناتك.' },
  'Identifiant ou mot de passe incorrect.': { en: 'Incorrect username or password.', fr: 'Identifiant ou mot de passe incorrect.', ar: 'اسم المستخدم أو كلمة المرور غير صحيحة.' },
  'Origine de connexion refusée.': { en: 'Sign-in origin rejected.', fr: 'Origine de connexion refusée.', ar: 'تم رفض مصدر تسجيل الدخول.' },
  'Trop de tentatives. Réessayez dans 15 minutes.': { en: 'Too many attempts. Try again in 15 minutes.', fr: 'Trop de tentatives. Réessayez dans 15 minutes.', ar: 'محاولات كثيرة. أعد المحاولة بعد 15 دقيقة.' },
  'Outil local, sans base': { en: 'Local tool, no database', fr: 'Outil local, sans base', ar: 'أداة محلية دون قاعدة بيانات' },
  'Accès admin révoqué': { en: 'Admin access revoked', fr: 'Accès admin révoqué', ar: 'تم سحب صلاحية المدير' },
  'Serveur d’administration introuvable. Lancez « node admin-server.js » puis ouvrez http://127.0.0.1:4173/admin-login.html': { en: 'Admin server not found. Run “node admin-server.js” then open http://127.0.0.1:4173/admin-login.html', fr: 'Serveur d’administration introuvable. Lancez « node admin-server.js » puis ouvrez http://127.0.0.1:4173/admin-login.html', ar: 'خادم الإدارة غير موجود. شغّل “node admin-server.js” ثم افتح http://127.0.0.1:4173/admin-login.html' },
  'Générer les accès des 5 parcours': { en: 'Generate access for the 5 programs', fr: 'Générer les accès des 5 parcours', ar: 'توليد صلاحيات المسارات الخمسة' },
  'Un clic crée l’identifiant et le mot de passe de L1, L2, L3, M1 et M2.': { en: 'One click creates the username and password for L1, L2, L3, M1 and M2.', fr: 'Un clic crée l’identifiant et le mot de passe de L1, L2, L3, M1 et M2.', ar: 'نقرة واحدة تنشئ اسم المستخدم وكلمة المرور لـ L1 وL2 وL3 وM1 وM2.' },
  'Générer les accès en un clic': { en: 'Generate access in one click', fr: 'Générer les accès en un clic', ar: 'توليد الصلاحيات بنقرة واحدة' },
  'Approuver immédiatement': { en: 'Approve immediately', fr: 'Approuver immédiatement', ar: 'الموافقة فوراً' },
  'Notez ces mots de passe maintenant : ils ne seront plus affichés. Chaque administrateur pourra ensuite changer les siens depuis « Mon profil ».': { en: 'Save these passwords now: they will not be shown again. Each administrator can then change theirs from “My profile”.', fr: 'Notez ces mots de passe maintenant : ils ne seront plus affichés. Chaque administrateur pourra ensuite changer les siens depuis « Mon profil ».', ar: 'احفظ كلمات المرور الآن فهي لن تظهر مرة أخرى. يمكن لكل مسؤول تغييرها لاحقاً من «ملفي الشخصي».' },
  'Copier tout': { en: 'Copy all', fr: 'Copier tout', ar: 'نسخ الكل' },
  'Copier': { en: 'Copy', fr: 'Copier', ar: 'نسخ' },
  'Copié': { en: 'Copied', fr: 'Copié', ar: 'تم النسخ' },
  'Télécharger (.txt)': { en: 'Download (.txt)', fr: 'Télécharger (.txt)', ar: 'تنزيل (.txt)' },
  'accès générés.': { en: 'accesses generated.', fr: 'accès générés.', ar: 'صلاحيات تم توليدها.' },
  '← Tableau de bord': { en: '← Dashboard', fr: '← Tableau de bord', ar: '← لوحة التحكم' },
  'Mon profil | Université de Relizane': { en: 'My profile | Relizane University', fr: 'Mon profil | Université de Relizane', ar: 'ملفي الشخصي | جامعة غليزان' },
  'Accès générés pour les parcours': { en: 'Program access generated', fr: 'Accès générés pour les parcours', ar: 'تم توليد صلاحيات المسارات' },
  'Mot de passe admin régénéré': { en: 'Admin password regenerated', fr: 'Mot de passe admin régénéré', ar: 'تم تجديد كلمة مرور المدير' },
  'Nouveau': { en: 'New', fr: 'Nouveau', ar: 'جديد' },
  'Favoris': { en: 'Favorites', fr: 'Favoris', ar: 'المفضلة' },
  'Ajouter aux favoris': { en: 'Add to favorites', fr: 'Ajouter aux favoris', ar: 'إضافة إلى المفضلة' },
  'Retirer des favoris': { en: 'Remove from favorites', fr: 'Retirer des favoris', ar: 'إزالة من المفضلة' },
  'Aucun favori pour le moment.': { en: 'No favorites yet.', fr: 'Aucun favori pour le moment.', ar: 'لا توجد مفضلات حالياً.' },
  'Touchez l’étoile d’une ressource pour la retrouver ici.': { en: 'Tap the star on a resource to find it here.', fr: 'Touchez l’étoile d’une ressource pour la retrouver ici.', ar: 'اضغط على النجمة في أي مورد لتجده هنا.' },
  'Modules': { en: 'Modules', fr: 'Modules', ar: 'المقاييس' },
  'Modules | Université de Relizane': { en: 'Modules | Relizane University', fr: 'Modules | Université de Relizane', ar: 'المقاييس | جامعة غليزان' },
  'Bibliothèque · Modules': { en: 'Library · Modules', fr: 'Bibliothèque · Modules', ar: 'المكتبة · المقاييس' },
  'Tout un module au même endroit : cours, TD, TP, examens et vidéos.': { en: 'A whole module in one place: courses, tutorials, labs, exams and videos.', fr: 'Tout un module au même endroit : cours, TD, TP, examens et vidéos.', ar: 'مقياس كامل في مكان واحد: دروس وأعمال موجهة وتطبيقية وامتحانات وفيديوهات.' },
  'Rechercher un module…': { en: 'Search for a module…', fr: 'Rechercher un module…', ar: 'ابحث عن مقياس…' },
  'Rechercher dans les modules': { en: 'Search modules', fr: 'Rechercher dans les modules', ar: 'ابحث في المقاييس' },
  'Aucun module trouvé.': { en: 'No module found.', fr: 'Aucun module trouvé.', ar: 'لم يتم العثور على مقياس.' },
  'module': { en: 'module', fr: 'module', ar: 'مقياس' },
  'TD': { en: 'Tutorial (TD)', fr: 'TD', ar: 'أعمال موجهة' },
  'TP': { en: 'Lab (TP)', fr: 'TP', ar: 'أعمال تطبيقية' },
  'Examen': { en: 'Exam', fr: 'Examen', ar: 'امتحان' },
  'Annonces': { en: 'Announcements', fr: 'Annonces', ar: 'إعلانات' },
  'Ressources les plus consultées': { en: 'Most viewed resources', fr: 'Ressources les plus consultées', ar: 'الموارد الأكثر اطلاعاً' },
  'Aucune consultation enregistrée pour le moment.': { en: 'No views recorded yet.', fr: 'Aucune consultation enregistrée pour le moment.', ar: 'لا توجد مشاهدات مسجلة حالياً.' },
  'ouvertures': { en: 'opens', fr: 'ouvertures', ar: 'فتح' },
  'téléchargements': { en: 'downloads', fr: 'téléchargements', ar: 'تنزيل' },
  'Modifier': { en: 'Edit', fr: 'Modifier', ar: 'تعديل' },
  'Modifier la ressource': { en: 'Edit resource', fr: 'Modifier la ressource', ar: 'تعديل المورد' },
  'Remplacer le fichier': { en: 'Replace file', fr: 'Remplacer le fichier', ar: 'استبدال الملف' },
  'même format, facultatif': { en: 'same format, optional', fr: 'même format, facultatif', ar: 'نفس الصيغة، اختياري' },
  'Annuler': { en: 'Cancel', fr: 'Annuler', ar: 'إلغاء' },
  'Enregistrer les modifications': { en: 'Save changes', fr: 'Enregistrer les modifications', ar: 'حفظ التعديلات' },
  'Ressource modifiée.': { en: 'Resource updated.', fr: 'Ressource modifiée.', ar: 'تم تعديل المورد.' },
  'Communication': { en: 'Communication', fr: 'Communication', ar: 'التواصل' },
  'Message en français': { en: 'Message in French', fr: 'Message en français', ar: 'الرسالة بالفرنسية' },
  'Message en anglais': { en: 'Message in English', fr: 'Message en anglais', ar: 'الرسالة بالإنجليزية' },
  'Message en arabe': { en: 'Message in Arabic', fr: 'Message en arabe', ar: 'الرسالة بالعربية' },
  'Destinataires': { en: 'Audience', fr: 'Destinataires', ar: 'الفئة المستهدفة' },
  'Importance': { en: 'Importance', fr: 'Importance', ar: 'الأهمية' },
  'Information': { en: 'Information', fr: 'Information', ar: 'معلومة' },
  'Important': { en: 'Important', fr: 'Important', ar: 'مهم' },
  'Affichée jusqu’au': { en: 'Shown until', fr: 'Affichée jusqu’au', ar: 'معروضة حتى' },
  'Publier l’annonce': { en: 'Publish announcement', fr: 'Publier l’annonce', ar: 'نشر الإعلان' },
  'Aucune annonce publiée.': { en: 'No announcements published.', fr: 'Aucune annonce publiée.', ar: 'لا توجد إعلانات منشورة.' },
  'Jusqu’au': { en: 'Until', fr: 'Jusqu’au', ar: 'حتى' },
  'Sans date de fin': { en: 'No end date', fr: 'Sans date de fin', ar: 'بدون تاريخ انتهاء' },
  'Annonce publiée. Publiez aussi assets/js/announcements.js sur l’hébergement.': { en: 'Announcement published. Also publish assets/js/announcements.js to your hosting.', fr: 'Annonce publiée. Publiez aussi assets/js/announcements.js sur l’hébergement.', ar: 'تم نشر الإعلان. انشر أيضاً assets/js/announcements.js على الاستضافة.' },
  'Visiteurs des 30 derniers jours': { en: 'Visitors in the last 30 days', fr: 'Visiteurs des 30 derniers jours', ar: 'الزوار خلال آخر 30 يوماً' },
  'Barres : visiteurs uniques par jour. Ligne : pages vues.': { en: 'Bars: unique visitors per day. Line: page views.', fr: 'Barres : visiteurs uniques par jour. Ligne : pages vues.', ar: 'الأعمدة: الزوار الفريدون يومياً. الخط: مشاهدات الصفحات.' },
  'visiteurs sur 30 jours': { en: 'visitors over 30 days', fr: 'visiteurs sur 30 jours', ar: 'زائر خلال 30 يوماً' },
  'visiteurs': { en: 'visitors', fr: 'visiteurs', ar: 'زوار' },
  'pages vues': { en: 'page views', fr: 'pages vues', ar: 'مشاهدة' },
  'Pages les plus visitées': { en: 'Most visited pages', fr: 'Pages les plus visitées', ar: 'الصفحات الأكثر زيارة' },
  'Sauvegarde et restauration': { en: 'Backup and restore', fr: 'Sauvegarde et restauration', ar: 'النسخ الاحتياطي والاستعادة' },
  'Télécharger une sauvegarde': { en: 'Download a backup', fr: 'Télécharger une sauvegarde', ar: 'تنزيل نسخة احتياطية' },
  'Restaurer depuis un fichier': { en: 'Restore from a file', fr: 'Restaurer depuis un fichier', ar: 'استعادة من ملف' },
  'Restaurer': { en: 'Restore', fr: 'Restaurer', ar: 'استعادة' },
  'Sauvegarde téléchargée.': { en: 'Backup downloaded.', fr: 'Sauvegarde téléchargée.', ar: 'تم تنزيل النسخة الاحتياطية.' },
  'Sauvegarde restaurée. Reconnectez-vous.': { en: 'Backup restored. Please sign in again.', fr: 'Sauvegarde restaurée. Reconnectez-vous.', ar: 'تمت الاستعادة. سجّل الدخول من جديد.' },
  'La restauration remplace les comptes, le catalogue et les statistiques actuels. Continuer ?': { en: 'Restoring replaces the current accounts, catalogue and statistics. Continue?', fr: 'La restauration remplace les comptes, le catalogue et les statistiques actuels. Continuer ?', ar: 'ستستبدل الاستعادة الحسابات والفهرس والإحصائيات الحالية. هل تريد المتابعة؟' },
  'Pour votre sécurité, choisissez un nouveau mot de passe avant de continuer.': { en: 'For your security, choose a new password before continuing.', fr: 'Pour votre sécurité, choisissez un nouveau mot de passe avant de continuer.', ar: 'لأمانك، اختر كلمة مرور جديدة قبل المتابعة.' },
  'Ressource modifiée': { en: 'Resource updated', fr: 'Ressource modifiée', ar: 'تم تعديل مورد' },
  'Fichier de ressource remplacé': { en: 'Resource file replaced', fr: 'Fichier de ressource remplacé', ar: 'تم استبدال ملف مورد' },
  'Annonce publiée': { en: 'Announcement published', fr: 'Annonce publiée', ar: 'تم نشر إعلان' },
  'Annonce supprimée': { en: 'Announcement deleted', fr: 'Annonce supprimée', ar: 'تم حذف إعلان' },
  'Sauvegarde téléchargée': { en: 'Backup downloaded', fr: 'Sauvegarde téléchargée', ar: 'تم تنزيل نسخة احتياطية' },
  'Sauvegarde restaurée': { en: 'Backup restored', fr: 'Sauvegarde restaurée', ar: 'تمت استعادة نسخة احتياطية' },
  'Révoquer': { en: 'Revoke', fr: 'Révoquer', ar: 'سحب الصلاحية' },
  'Bienvenue à l’Université de Relizane. Visiteurs, étudiantes et étudiants, nous sommes heureux de vous accueillir. Explorez les cours, travaux dirigés, travaux pratiques, examens et vidéos du Département d’informatique. Choisissez votre niveau, votre spécialité et votre semestre pour commencer.': { en: 'Welcome to Relizane University. Visitors, students, and guests, we are delighted to welcome you. Explore courses, tutorials, practical work, exams, and videos from the Department of Computer Science. Choose your level, program, and semester to get started.', fr: 'Bienvenue à l’Université de Relizane. Visiteurs, étudiantes et étudiants, nous sommes heureux de vous accueillir. Explorez les cours, travaux dirigés, travaux pratiques, examens et vidéos du Département d’informatique. Choisissez votre niveau, votre spécialité et votre semestre pour commencer.', ar: 'مرحباً بزوار جامعة غليزان وطلبتها. يسعدنا استقبالكم. اكتشفوا الدروس والأعمال الموجهة والتطبيقية والامتحانات والفيديوهات الخاصة بقسم الإعلام الآلي. اختاروا مستواكم وتخصصكم والسداسي للبدء.' },
  'Demander': { en: 'Request', fr: 'Demander', ar: 'طلب' },
  'Demander une ressource': { en: 'Request a resource', fr: 'Demander une ressource', ar: 'طلب مورد' },
  'Bibliothèque · Demandes': { en: 'Library · Requests', fr: 'Bibliothèque · Demandes', ar: 'المكتبة · الطلبات' },
  'Il manque un cours, un TD ou un corrigé ? Dites-le-nous : les administrateurs de votre parcours verront votre demande.': { en: 'Missing a course, a TD or a solution? Tell us: the administrators of your programme will see your request.', fr: 'Il manque un cours, un TD ou un corrigé ? Dites-le-nous : les administrateurs de votre parcours verront votre demande.', ar: 'ينقصك درس أو أعمال موجهة أو تصحيح؟ أخبرنا: سيرى مشرفو تخصصك طلبك.' },
  'Je ne sais pas': { en: 'I don’t know', fr: 'Je ne sais pas', ar: 'لا أعرف' },
  'Peu importe': { en: 'Any', fr: 'Peu importe', ar: 'أي نوع' },
  'Correction': { en: 'Solution / correction', fr: 'Correction', ar: 'تصحيح' },
  'Votre demande': { en: 'Your request', fr: 'Votre demande', ar: 'طلبك' },
  'Votre prénom': { en: 'Your first name', fr: 'Votre prénom', ar: 'اسمك الأول' },
  'Envoyer la demande': { en: 'Send request', fr: 'Envoyer la demande', ar: 'إرسال الطلب' },
  'Écrivez votre demande en quelques mots (5 caractères minimum).': { en: 'Write your request in a few words (5 characters minimum).', fr: 'Écrivez votre demande en quelques mots (5 caractères minimum).', ar: 'اكتب طلبك في بضع كلمات (5 أحرف على الأقل).' },
  'Envoi…': { en: 'Sending…', fr: 'Envoi…', ar: 'جارٍ الإرسال…' },
  'Merci ! Votre demande a été transmise aux administrateurs.': { en: 'Thank you! Your request has been sent to the administrators.', fr: 'Merci ! Votre demande a été transmise aux administrateurs.', ar: 'شكراً! تم إرسال طلبك إلى المشرفين.' },
  'Le serveur de la bibliothèque est injoignable pour le moment.': { en: 'The library server cannot be reached right now.', fr: 'Le serveur de la bibliothèque est injoignable pour le moment.', ar: 'تعذّر الوصول إلى خادم المكتبة حالياً.' },
  'Connexion impossible. Vérifiez votre réseau et réessayez.': { en: 'Connection failed. Check your network and try again.', fr: 'Connexion impossible. Vérifiez votre réseau et réessayez.', ar: 'تعذّر الاتصال. تحقق من الشبكة وأعد المحاولة.' },
  'Fichiers du module': { en: 'Module files', fr: 'Fichiers du module', ar: 'ملفات المقياس' },
  'Choisissez plusieurs fichiers à la fois : cours, TD, TP, corrigés… Précisez ensuite le type de chacun.': { en: 'Choose several files at once: courses, TD, TP, solutions… then set the type of each.', fr: 'Choisissez plusieurs fichiers à la fois : cours, TD, TP, corrigés… Précisez ensuite le type de chacun.', ar: 'اختر عدة ملفات دفعة واحدة: دروس، أعمال موجهة، تصحيحات… ثم حدّد نوع كل ملف.' },
  'Vos envois sont vérifiés par l’administrateur principal avant d’être visibles par les étudiants.': { en: 'Your uploads are reviewed by the principal administrator before students can see them.', fr: 'Vos envois sont vérifiés par l’administrateur principal avant d’être visibles par les étudiants.', ar: 'يراجع المشرف الرئيسي ما ترسله قبل أن يظهر للطلبة.' },
  'Retirer': { en: 'Remove', fr: 'Retirer', ar: 'إزالة' },
  'fichier(s) envoyé(s) à l’administrateur principal pour validation.': { en: 'file(s) sent to the principal administrator for review.', fr: 'fichier(s) envoyé(s) à l’administrateur principal pour validation.', ar: 'ملف(ات) أُرسلت إلى المشرف الرئيسي للمراجعة.' },
  'fichier(s) enregistré(s).': { en: 'file(s) saved.', fr: 'fichier(s) enregistré(s).', ar: 'ملف(ات) تم حفظها.' },
  'Validation': { en: 'Review', fr: 'Validation', ar: 'المراجعة' },
  'Suivi': { en: 'Tracking', fr: 'Suivi', ar: 'المتابعة' },
  'Ressources à valider': { en: 'Resources to review', fr: 'Ressources à valider', ar: 'موارد في انتظار المراجعة' },
  'Mes envois': { en: 'My uploads', fr: 'Mes envois', ar: 'ما أرسلته' },
  'Demandes des étudiants': { en: 'Student requests', fr: 'Demandes des étudiants', ar: 'طلبات الطلبة' },
  'Étudiants': { en: 'Students', fr: 'Étudiants', ar: 'الطلبة' },
  'Afficher les demandes traitées': { en: 'Show completed requests', fr: 'Afficher les demandes traitées', ar: 'عرض الطلبات المعالجة' },
  'Aucune ressource en attente de validation.': { en: 'No resource waiting for review.', fr: 'Aucune ressource en attente de validation.', ar: 'لا توجد موارد في انتظار المراجعة.' },
  'Aucun envoi en attente.': { en: 'No upload waiting.', fr: 'Aucun envoi en attente.', ar: 'لا توجد ملفات في الانتظار.' },
  'Envoyé par': { en: 'Sent by', fr: 'Envoyé par', ar: 'أرسله' },
  'Aperçu': { en: 'Preview', fr: 'Aperçu', ar: 'معاينة' },
  'Confirmer le refus': { en: 'Confirm rejection', fr: 'Confirmer le refus', ar: 'تأكيد الرفض' },
  'Motif du refus (facultatif)': { en: 'Reason (optional)', fr: 'Motif du refus (facultatif)', ar: 'سبب الرفض (اختياري)' },
  'En attente de validation': { en: 'Waiting for review', fr: 'En attente de validation', ar: 'في انتظار المراجعة' },
  'Retirer l’envoi': { en: 'Withdraw', fr: 'Retirer l’envoi', ar: 'سحب' },
  'Refusé': { en: 'Rejected', fr: 'Refusé', ar: 'مرفوض' },
  'Masquer': { en: 'Hide', fr: 'Masquer', ar: 'إخفاء' },
  'Aucune demande pour le moment.': { en: 'No request yet.', fr: 'Aucune demande pour le moment.', ar: 'لا توجد طلبات حالياً.' },
  'Traitée': { en: 'Done', fr: 'Traitée', ar: 'تمت المعالجة' },
  'Note (facultatif)': { en: 'Note (optional)', fr: 'Note (facultatif)', ar: 'ملاحظة (اختياري)' },
  'Marquer comme traitée': { en: 'Mark as done', fr: 'Marquer comme traitée', ar: 'تعليم كمعالجة' },
  'Rouvrir': { en: 'Reopen', fr: 'Rouvrir', ar: 'إعادة فتح' },
  'Ressource soumise': { en: 'Resource submitted', fr: 'Ressource soumise', ar: 'تم إرسال مورد للمراجعة' },
  'Ressource soumise à validation': { en: 'Resource submitted for review', fr: 'Ressource soumise à validation', ar: 'تم إرسال مورد للمراجعة' },
  'Envoi retiré': { en: 'Submission withdrawn', fr: 'Envoi retiré', ar: 'تم سحب إرسال' },
  'Envoi masqué': { en: 'Submission dismissed', fr: 'Envoi masqué', ar: 'تم إخفاء إرسال' },
  'Ressource approuvée': { en: 'Resource approved', fr: 'Ressource approuvée', ar: 'تمت الموافقة على مورد' },
  'Ressource refusée': { en: 'Resource rejected', fr: 'Ressource refusée', ar: 'تم رفض مورد' },
  'Demande traitée': { en: 'Request completed', fr: 'Demande traitée', ar: 'تمت معالجة طلب' },
  'Demande supprimée': { en: 'Request deleted', fr: 'Demande supprimée', ar: 'تم حذف طلب' },
  'Calendrier': { en: 'Calendar', fr: 'Calendrier', ar: 'الروزنامة' },
  'Bibliothèque · Calendrier': { en: 'Library · Calendar', fr: 'Bibliothèque · Calendrier', ar: 'المكتبة · الروزنامة' },
  'Prochain examen': { en: 'Next exam', fr: 'Prochain examen', ar: 'الامتحان القادم' },
  'Lecteur PDF': { en: 'PDF reader', fr: 'Lecteur PDF', ar: 'قارئ PDF' },
  'Date d’examen ajoutée': { en: 'Exam date added', fr: 'Date d’examen ajoutée', ar: 'تمت إضافة موعد امتحان' },
  'Date d’examen supprimée': { en: 'Exam date deleted', fr: 'Date d’examen supprimée', ar: 'تم حذف موعد امتحان' },
  'Archive ZIP importée': { en: 'ZIP archive imported', fr: 'Archive ZIP importée', ar: 'تم استيراد أرشيف ZIP' },
  'Sauvegarde enregistrée': { en: 'Backup saved', fr: 'Sauvegarde enregistrée', ar: 'تم حفظ نسخة احتياطية' },
};

let currentLanguage = 'en';

function canonicalPhrase(value) {
  const text = value.trim();
  if (Object.hasOwn(translations, text)) {
    return text;
  }
  for (const [source, variants] of Object.entries(translations)) {
    if (Object.values(variants).includes(text)) {
      return source;
    }
  }
  return null;
}

function t(value) {
  const key = canonicalPhrase(value);
  return key ? translations[key][currentLanguage] || translations[key].en : value;
}

function translatePage() {
  document.documentElement.lang = currentLanguage === 'ar' ? 'ar' : currentLanguage;
  document.documentElement.dir = currentLanguage === 'ar' ? 'rtl' : 'ltr';
  document.body.classList.toggle('is-arabic', currentLanguage === 'ar');

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.nodeValue.trim() || node.parentElement.closest('script,style,textarea,[data-no-translate],[contenteditable="true"],.resource-card h3,.resource-description,.dashboard-resource-heading strong,.dashboard-resource-description')) {
      continue;
    }
    const leading = node.nodeValue.match(/^\s*/)[0];
    const trailing = node.nodeValue.match(/\s*$/)[0];
    const translated = t(node.nodeValue.trim());
    if (translated !== node.nodeValue.trim()) {
      node.nodeValue = `${leading}${translated}${trailing}`;
    }
  }

  document.querySelectorAll('[placeholder],[aria-label],[title]').forEach((element) => {
    ['placeholder', 'aria-label', 'title'].forEach((attribute) => {
      if (element.hasAttribute(attribute)) {
        element.setAttribute(attribute, t(element.getAttribute(attribute)));
      }
    });
  });

  const titleKey = canonicalPhrase(document.title);
  if (titleKey) {
    document.title = t(titleKey);
  }
}

function addLanguagePicker() {
  const header = document.querySelector('.site-header, .admin-topbar, .login-header');
  if (!header || header.querySelector('.language-picker')) {
    return;
  }

  const wrapper = document.createElement('label');
  wrapper.className = 'language-picker';
  wrapper.innerHTML = '<span class="sr-only">Select language</span><select aria-label="Language"><option value="en">English</option><option value="fr">Français</option><option value="ar">العربية</option></select>';
  const holder = header.querySelector('.main-nav, .partner-logos, .admin-partners');
  if (holder) {
    holder.append(wrapper);
  } else {
    header.append(wrapper);
  }

  const select = wrapper.querySelector('select');
  select.value = currentLanguage;
  select.addEventListener('change', () => {
    currentLanguage = select.value;
    try { localStorage.setItem('relizane-language', currentLanguage); } catch {}
    document.querySelectorAll('.language-picker select').forEach((picker) => { picker.value = currentLanguage; });
    translatePage();
    window.dispatchEvent(new CustomEvent('site-language-change', { detail: { language: currentLanguage } }));
  });
}

function pickVoice(voices, language) {
  const prefix = language.toLowerCase();
  const byLang = voices.filter((voice) => (voice.lang || '').replace('_', '-').toLowerCase().startsWith(prefix));
  const byName = language === 'ar' ? voices.filter((voice) => /arab|عرب|hoda|naayf|hamed|zariyah|laila|maged|tarik|shakir/i.test(voice.name)) : [];
  const candidates = byLang.length ? byLang : byName;
  return candidates.find((voice) => voice.localService) || candidates[0] || null;
}

function initializeWelcomeSpeech() {
  const button = document.querySelector('#welcome-speak');
  if (!button) {
    return;
  }

  let speaking = false;
  let activeUtterance = null;
  let activeAudio = null;
  let watchdog = null;
  const label = () => button.querySelector('span:last-child');
  const robot = () => document.querySelector('.welcome-bot');
  const status = () => document.querySelector('#welcome-status');

  function setIdle() {
    speaking = false;
    activeUtterance = null;
    window.clearTimeout(watchdog);
    robot()?.classList.remove('is-speaking');
    label().textContent = t('Écouter le message');
  }

  function setSpeaking() {
    speaking = true;
    robot()?.classList.add('is-speaking');
    label().textContent = t('Arrêter la lecture');
  }

  function stopAll() {
    window.clearTimeout(watchdog);
    try { window.speechSynthesis.cancel(); } catch {}
    if (activeAudio) { activeAudio.pause(); activeAudio = null; }
    setIdle();
  }

  /* Secours : enregistrement arabe fourni dans assets/audio/welcome-ar.mp3 */
  function playRecording() {
    return new Promise((resolve) => {
      const audio = new Audio('assets/audio/welcome-ar.mp3');
      audio.addEventListener('ended', () => { activeAudio = null; setIdle(); });
      audio.addEventListener('error', () => resolve(false), { once: true });
      audio.play().then(() => { activeAudio = audio; setSpeaking(); resolve(true); }).catch(() => resolve(false));
    });
  }

  function noVoiceMessage(voices) {
    const languages = [...new Set(voices.map((voice) => voice.lang))].join(', ') || '—';
    return `${t('Aucune voix arabe n’est installée dans ce navigateur. La lecture a été demandée en arabe; installez une voix arabe dans les paramètres vocaux du système si vous n’entendez rien.')} [${languages}]`;
  }

  button.addEventListener('click', async () => {
    if (speaking) { stopAll(); return; }
    const hasSpeech = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
    if (!hasSpeech && currentLanguage !== 'ar') {
      status().textContent = t('La synthèse vocale n’est pas disponible dans ce navigateur.');
      return;
    }

    let voices = hasSpeech ? window.speechSynthesis.getVoices() : [];
    if (hasSpeech && !voices.length) {
      voices = await new Promise((resolve) => {
        const timer = window.setTimeout(() => resolve(window.speechSynthesis.getVoices()), 2500);
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          window.clearTimeout(timer);
          resolve(window.speechSynthesis.getVoices());
        }, { once: true });
      });
    }
    const message = t('Bienvenue à l’Université de Relizane. Visiteurs, étudiantes et étudiants, nous sommes heureux de vous accueillir. Explorez les cours, travaux dirigés, travaux pratiques, examens et vidéos du Département d’informatique. Choisissez votre niveau, votre spécialité et votre semestre pour commencer.');
    const matchingVoice = pickVoice(voices, currentLanguage);

    async function arabicFallback() {
      if (await playRecording()) { status().textContent = ''; return; }
      status().textContent = hasSpeech ? noVoiceMessage(voices) : t('La synthèse vocale n’est pas disponible dans ce navigateur.');
      setIdle();
    }

    if (currentLanguage === 'ar' && !matchingVoice) { await arabicFallback(); return; }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = matchingVoice?.lang || languageLocales[currentLanguage];
    if (matchingVoice) utterance.voice = matchingVoice;
    utterance.rate = currentLanguage === 'ar' ? 0.9 : 0.96;
    let started = false;
    utterance.onstart = () => { started = true; window.clearTimeout(watchdog); };
    utterance.onerror = async (event) => {
      if (event.error === 'canceled' || event.error === 'interrupted') return;
      window.clearTimeout(watchdog);
      setIdle();
      if (currentLanguage === 'ar') { await arabicFallback(); return; }
      status().textContent = t('La lecture vocale a échoué. Vérifiez les voix installées dans votre navigateur ou système.');
    };
    utterance.onend = setIdle;
    activeUtterance = utterance;
    status().textContent = '';
    setSpeaking();
    // Chrome ignore parfois speak() juste après cancel(): petit délai
    window.setTimeout(() => {
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    }, 120);
    // Voix sélectionnée mais silencieuse (voix « en ligne » sans connexion, etc.)
    watchdog = window.setTimeout(async () => {
      if (started || !speaking) return;
      try { window.speechSynthesis.cancel(); } catch {}
      setIdle();
      if (currentLanguage === 'ar') await arabicFallback();
      else status().textContent = t('La lecture vocale a échoué. Vérifiez les voix installées dans votre navigateur ou système.');
    }, 4000);
  });
  window.addEventListener('site-language-change', () => {
    if (speaking) stopAll();
  });
}

function recordPublicPageVisit() {
  const publicPages = new Set(['/', '/index.html', '/matieres.html', '/annales.html', '/videos.html']);
  if (!publicPages.has(window.location.pathname)) return;
  fetch('/api/visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page: window.location.pathname })
  }).catch(() => {});
}

try {
  const savedLanguage = localStorage.getItem('relizane-language');
  if (['en', 'fr', 'ar'].includes(savedLanguage)) {
    currentLanguage = savedLanguage;
  }
} catch {}

window.t = t;
addLanguagePicker();
translatePage();
initializeWelcomeSpeech();
recordPublicPageVisit();

const languageObserver = new MutationObserver((mutations) => {
  if (mutations.some((mutation) => mutation.type === 'childList' && mutation.addedNodes.length)) {
    translatePage();
  }
});
languageObserver.observe(document.body, { childList: true, subtree: true, characterData: true });