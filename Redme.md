# 🌿 GreenGuard – Plant Identification and Care Management System

**Identify. Nurture. Protect.**

GreenGuard is a web-based plant identification and care management system designed to help plant enthusiasts identify plant species, manage their personal plant collections and maintain healthy plants through scheduled care reminders.

The platform provides a user-friendly interface that brings plant identification, plant information and care management together in one place.

---

## 📖 Project Overview

Plant owners often face difficulties in identifying plant species, understanding their care requirements and maintaining regular care schedules.

GreenGuard addresses these challenges by providing a centralized platform that simplifies plant identification and everyday plant care.

## 🎯 Project Objectives

- Simplify plant identification using images.
- Provide relevant plant information.
- Help users organize their personal plant collections.
- Maintain regular plant care schedules.
- Provide timely care notifications.
- Promote healthy plant growth.

---

## ✨ Key Features

### 🔍 Plant Identification
- Identify plants by uploading images.
- Capture plant images using a live camera.
- Retrieve common and scientific names.
- Display plant family and genus.
- View identification confidence scores.

### 🪴 My Garden
- Save identified plants.
- Manage personal plant collections.
- View previously identified plants.
- Access saved plant information.

### 🔔 Plant Care Reminders
- Watering reminders.
- Fertilization reminders.
- Plant rotation reminders.
- Pest control reminders.
- View today's, upcoming and overdue tasks.
- Track reminder status.

### 📧 Email Notifications
- Receive plant care reminder notifications.
- Email integration using PHPMailer.
- Gmail SMTP support.

### 👤 User Management
- User registration and login.
- Password hashing.
- Session-based authentication.
- Role-based access control.

### 🛠️ Admin Dashboard
- View and manage registered users.
- Monitor identified plant records.
- Manage plant care reminders.
- Delete unnecessary records.

---

## 💻 Technology Stack

| Component | Technology |
|---|---|
| Frontend | HTML5, CSS3, JavaScript |
| Backend | PHP, Python |
| Framework | Flask |
| Database | MySQL |
| Plant Identification | Plant.id API |
| Email Integration | PHPMailer, Gmail SMTP |
| Local Server | XAMPP |
| Database Management | phpMyAdmin |
| Code Editor | Visual Studio Code |
| Version Control | Git and GitHub |

---

## 🏗️ System Architecture

```text
              User / Administrator
                       |
                       v
              Web User Interface
             HTML, CSS, JavaScript
                       |
                       v
                  PHP Backend
                   /       \
                  /         \
                 v           v
          MySQL Database   Flask Server
                               |
                               v
                         Plant.id API
                               |
                               v
                    Identification Results
```

PHP handles user authentication, reminder management and database operations, while the Flask server processes plant identification requests and communicates with the Plant.id API.

---

## 🔄 Application Workflow

1. The user registers or logs into the application.
2. The user uploads or captures a plant image.
3. The image is processed through the plant identification service.
4. Plant identification results are displayed.
5. The user saves the identified plant to their personal collection.
6. The user creates plant care reminders.
7. Email notifications help users maintain their care schedules.
8. The administrator manages users, plant records and reminders.

---

## 🗃️ Database Management

GreenGuard uses MySQL to store and manage application data.

The main database tables include:

| Table | Description |
|---|---|
| `users` | Stores user account information and roles |
| `scanned_plant` | Stores identified plant information |
| `reminders` | Stores plant care tasks and schedules |
| `contact_messages` | Stores user inquiries and feedback |

---

## 🚀 Installation and Setup

### Prerequisites

Make sure the following software is installed:

- XAMPP
- Python
- PHP
- MySQL
- Git
- Visual Studio Code


## 🔒 Security

- Password hashing for user credentials.
- Session-based authentication.
- Separate user and administrator access.
- API credentials and email passwords should be stored securely and excluded from the public repository.

---

## 📸 Application Screenshots

Add screenshots of the following application modules:

- Home Page
- Login and Registration
- Plant Identification
- Identification Results
- My Garden
- Plant Care Reminders
- Admin Dashboard

---

## 🔮 Future Enhancements

- Plant disease detection and diagnosis.
- Disease treatment recommendations.
- Personalized plant care guidelines.
- Weather-based watering recommendations.
- Plant growth tracking.
- Mobile application integration.
- Multilingual support.

---

## 📚 Learning Outcomes

This project demonstrates practical knowledge of:

- Full-stack web development.
- REST API integration.
- Relational database management.
- User authentication and authorization.
- PHP and Python integration.
- Email notification systems.
- Software development and system design.

---


