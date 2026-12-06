---
name: migrate-assess
description: Before an agent is moved from the platform it is bound to, or when you want to know how tied it is and what each coupling would become elsewhere, after Inspect has written its composition.
---

# Assess a move

Part of migrate. Before an agent is moved from the platform it is bound to, or when you want to know how tied it is and what each coupling would become elsewhere, after Inspect has written its composition.

## When to use this

Before an agent is moved from the platform it is bound to, or when you want to know how tied it is and what each coupling would become elsewhere, after Inspect has written its composition.

## What this needs

- composition (application/json, optional: the agent's composition.json, attached or in the message)
- composition_url (url, optional: the https address of a composition.json too large to send; give this or the composition)
- destinations (text, required: the platforms to assess a move to, on a destinations: line)

## What a good result looks like

An assessment for each destination that counts what moves as it is and how each bound part comes out, gives for each part the answer, what differs, what it takes and the conditions it checked, lists the add-on options, says where the map does not know, and cites each answer's source and date.

## What it produces

- assessment (application/vnd.agentmesh.migration-assessment+json, per task)
- assessment-md (text/markdown, per task)

## When it comes back empty

When the composition has no bound parts, every part moves as it is and the assessment says so; when the map has no answer for a part, the part is listed as not in the map; when it has an answer the docs do not settle, it is listed as not known.

## How to do it

Attach the composition.json, or put its JSON in the message, or give its https address on a composition-url: line, and name the destinations on a destinations: line. The script reads the equivalence map from the catalog with one GET, finds each bound part's platform feature by its harness and native name, looks up its equivalences to each destination, checks each one's conditions against the composition, picks the best answer in the order native, standard, add-on, none, counts every part once, asks the model for a short summary of each destination, and writes assessment.json and assessment.md. It changes nothing.

## Scripts

Run these from this skill's folder; each one says what it needs at the top.
