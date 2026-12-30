# 这是 Linus 的个人主页！

## 维护「我的项目经历」

首页「我的项目经历」维护在 [`_includes/projects.md`](_includes/projects.md)。用 `###` 写分组，用 `-` 写项目，用 `**` 加粗项目名。项目下的奖项或备注另起一段，空一行后缩进两个空格。

## 维护「学习天地」

首页「学习天地」按课程名称归档，每门课程支持：**课程体验**、**期末历年题**（含总编与分年份多个文件）、**开卷资料**、**复习资料**、**思考题与论文**（有内容时自动展示）、**课程概要**（按日期拆分，每个日期一个 `.md` 文件）。

- **访问规则**：
  - 所有 `.md` 文件（课程体验、解析笔记、复习笔记、课程概要）均仅在当前页面内的阅读器中打开；
  - 所有 `.pdf` 文件均同时提供「新标签页预览」与「直接下载」。

### 推荐目录结构

```text
assets/study/
├── courses.json                        # 总课程索引
└── courses/
    └── <course-id>/                    # 按课程新建目录
        ├── review.md                   # 课程体验
        ├── past-exams/                 # 期末历年题（总编 + 多年文件）
        ├── open-book/                  # 开卷资料
        ├── review-materials/           # 复习资料
        └── lectures/                   # 课程概要（如 2025-09-16.md）
```

### 在 `assets/study/courses.json` 新增一门课程

```json
{
  "id": "linear-algebra",
  "name": "线性代数（甲）",
  "category": "数理基础",
  "semester": "大一秋冬",
  "teacher": "任课教师姓名",
  "credits": "3.5 学分",
  "summary": "一句话概括这门课的体验与建议。",
  "review": {
    "title": "线性代数（甲）课程体验",
    "file": "/assets/study/courses/linear-algebra/review.md",
    "updatedAt": "2026.12.30"
  },
  "pastExams": {
    "compilations": [
      {
        "title": "2021–2025 期末历年题总编",
        "format": "PDF",
        "url": "/assets/study/courses/linear-algebra/past-exams/compilation.pdf",
        "note": "含近五年真题合集"
      }
    ],
    "years": [
      {
        "year": "2025",
        "label": "2024–2025 学年",
        "files": [
          {
            "title": "2025 秋冬期末真题",
            "format": "PDF",
            "url": "/assets/study/courses/linear-algebra/past-exams/2025-exam.pdf"
          },
          {
            "title": "2025 秋冬真题解析",
            "format": "MD",
            "url": "/assets/study/courses/linear-algebra/past-exams/2025-solution.md"
          }
        ]
      }
    ]
  },
  "openBook": [],
  "reviewMaterials": [],
  "lectureNotes": [
    {
      "date": "2025-09-16",
      "title": "第 01 讲：行列式与矩阵运算",
      "file": "/assets/study/courses/linear-algebra/lectures/2025-09-16.md",
      "summary": "本讲要点一句话摘要"
    }
  ]
}
```

## 本地预览

GitHub Pages 用 Jekyll 将 Markdown 渲染进首页。安装 Jekyll 后，在仓库根目录运行 `jekyll serve` 可预览完整页面。
