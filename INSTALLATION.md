# Installer l'appareil photo jetable

Tout se fait depuis un ordinateur. Gardez l'ordre des étapes.

## 1. Publier la page sur GitHub

1. Sur github.com : **New repository**, un nom court (il sera dans l'adresse), **Public**, sans README.
2. Envoyer les fichiers de ce dossier dans ce dépôt.
3. Dans le dépôt : **Settings > Pages > Deploy from a branch**, branche `main`, dossier `/ (root)`, **Save**.
4. Une ou deux minutes plus tard, l'adresse de la page s'affiche au même endroit.

L'application démarre en **mode essai** : bandeau noir en haut, rien n'est envoyé, mot de passe « essai ». Essayez-la sur un iPhone et un Android, flash compris, avant de continuer.

## 2. Créer le tableau et le script Google

Choisissez le compte Google qui gardera les photos. Prévoyez environ 2 Go libres.

1. Sur sheets.google.com, créez un tableau vide, par exemple « Photos jetables ».
2. **Extensions > Apps Script**. Effacez le contenu et collez tout le fichier `google/script-photos.js`. Enregistrez.
3. En haut, choisissez la fonction **installer**, puis **Exécuter**. Google demande des autorisations : c'est votre propre script, vous l'autorisez à accéder à votre Drive et à ce tableau. Si Google affiche « application non validée », passez par **Paramètres avancés**.
4. Dans le tableau, onglet **Réglages** : écrivez le mot de passe et vérifiez les trois dates.
5. Rechargez le tableau : un menu **Appareil photo** apparaît. Choisissez **Vérifier les réglages**.

## 3. Relier les deux

1. Dans Apps Script : **Déployer > Nouveau déploiement**, type **Application Web**.
   - Exécuter en tant que : **moi**
   - Qui a accès : **tout le monde** (et non « tout le monde disposant d'un compte Google »)
2. Copiez l'adresse qui finit par `/exec`.
3. Collez-la dans `reglages.js`, entre les guillemets de `adresseScript`, puis envoyez ce fichier sur GitHub.

Le bandeau du mode essai disparaît. Pour le retrouver, ajoutez `?essai` à la fin de l'adresse.

## 4. Répéter avant le mariage

1. Dans **Réglages**, mettez une ouverture passée, une fin dans 30 minutes et une révélation dans 35 minutes. Un changement est pris en compte en 30 secondes environ.
2. Prenez des photos avec plusieurs téléphones, dont une en mode avion, puis attendez la révélation.
3. Remettez les vraies dates.
4. Menu **Appareil photo > Remettre à zéro après une répétition**. Les téléphones oublient leur pellicule et les photos de test sont archivées dans Drive.

**Ne faites jamais de remise à zéro le jour du mariage.**

## Pendant et après la fête

- **Trier facilement** : dans le tableau, sur un ordinateur, menu **Appareil photo > Choisir les photos**. Une fenêtre montre les photos en miniature avec les cases **Préférée** et **Retirer**. Avant la révélation, elle dévoile la surprise.
- **Trier sur téléphone** : ouvrez l'adresse de la page suivie de `tri.html`. Elle demande le **Mot de passe des mariés**, à choisir dans l'onglet **Réglages** : 8 caractères au moins, différent de celui des invités. Ne le partagez pas, car cette page montre les photos avant la révélation. Videz la case pour fermer la page.
- **Retirer une photo** : onglet **Photos**, cochez **Retirer** sur sa ligne. Le prénom et l'heure aident à la retrouver. Décochez pour la remettre.
- **Mettre une photo en avant** : onglet **Photos**, cochez **Préférée**. Elle apparaît tout en haut de la galerie, dans « Nos préférées ». Le lien **Voir la photo** l'ouvre dans Drive pour la reconnaître.
- **Corriger un prénom** : onglet **Pellicules**, colonne **Prénom**.
- **Ne supprimez pas de ligne** dans **Pellicules** ou **Photos**.
- **Garder les photos** : dans Drive, dossier « Photos jetables du mariage », clic droit sur **Album > Télécharger**.
- **Fermer la galerie** : dans Drive, remettez l'accès du dossier **Album** sur « Limité ». Dans Apps Script, **Déployer > Gérer les déploiements > Archiver** arrête aussi les envois.

## Bon à savoir

- Les deux mots de passe ne doivent figurer dans aucun fichier du dépôt GitHub, qui est public.
- Après une modification du script Google, relancez **installer** (rien n'est effacé), puis publiez une **nouvelle version** du déploiement existant : l'adresse reste la même.
- Sur iPhone, le bouton silencieux coupe le bruit du déclencheur. Il y a aussi un bouton **Son** dans l'application.
