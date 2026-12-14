
import sys
import json
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

warnings.filterwarnings("ignore")

BASE_DIR = Path(__file__).resolve().parent
BACKEND_DIR = BASE_DIR.parent
CSV_PATH = BACKEND_DIR / "data" / "Leads.csv"
MODEL_PATH = BASE_DIR / "propensity_model.joblib"

# These are features available in the Kaggle dataset.
# The Converted column is deliberately excluded from the input features.
NUMERIC_FEATURES = [
    "TotalVisits",
    "Total Time Spent on Website",
    "Page Views Per Visit",
    "Asymmetrique Activity Score",
    "Asymmetrique Profile Score",
]

CATEGORICAL_FEATURES = [
    "Lead Origin",
    "Lead Source",
    "Last Activity",
    "Country",
    "Specialization",
    "What is your current occupation",
    "Lead Quality",
    "Lead Profile",
    "City",
    "Asymmetrique Activity Index",
    "Asymmetrique Profile Index",
]

FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def clean_dataset(data):
    data = data.copy()

    for column in CATEGORICAL_FEATURES:
        data[column] = (
            data[column]
            .astype("string")
            .str.strip()
            .replace({
                "": pd.NA,
                "Select": pd.NA,
                "nan": pd.NA,
                "None": pd.NA
            })
        )

    for column in NUMERIC_FEATURES:
        data[column] = pd.to_numeric(
            data[column],
            errors="coerce"
        )

    return data[FEATURES]


def create_model():
    numeric_pipeline = Pipeline(steps=[
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler())
    ])

    categorical_pipeline = Pipeline(steps=[
        (
            "imputer",
            SimpleImputer(
                strategy="constant",
                fill_value="Unknown"
            )
        ),
        (
            "encoder",
            OneHotEncoder(handle_unknown="ignore")
        )
    ])

    preprocessing = ColumnTransformer(
        transformers=[
            ("numeric", numeric_pipeline, NUMERIC_FEATURES),
            ("categorical", categorical_pipeline, CATEGORICAL_FEATURES)
        ]
    )

    return Pipeline(steps=[
        ("preprocessing", preprocessing),
        (
            "classifier",
            LogisticRegression(
                max_iter=1500,
                random_state=42
            )
        )
    ])


def get_band(score):
    if score >= 70:
        return "High"
    if score >= 40:
        return "Medium"
    return "Low"


def train_model():
    if not CSV_PATH.exists():
        raise FileNotFoundError(
            f"Kaggle CSV file not found: {CSV_PATH}"
        )

    data = pd.read_csv(
        CSV_PATH,
        encoding="utf-8-sig",
        low_memory=False
    )

    if "Converted" not in data.columns:
        raise ValueError("Converted target column is missing.")

    required_columns = FEATURES + ["Converted"]

    missing_columns = [
        column for column in required_columns
        if column not in data.columns
    ]

    if missing_columns:
        raise ValueError(
            "Missing CSV columns: " + ", ".join(missing_columns)
        )

    target = pd.to_numeric(
        data["Converted"],
        errors="coerce"
    )

    valid_rows = target.isin([0, 1])

    data = data.loc[valid_rows].copy()
    target = target.loc[valid_rows].astype(int)

    if target.nunique() != 2:
        raise ValueError(
            "Training requires both converted and not-converted records."
        )

    features = clean_dataset(data)

    model = create_model()

    # Evaluate with out-of-fold predictions.
    # Each historical record is scored by a model that did not train on it.
    cv = StratifiedKFold(
        n_splits=5,
        shuffle=True,
        random_state=42
    )

    probabilities = cross_val_predict(
        model,
        features,
        target,
        cv=cv,
        method="predict_proba",
        n_jobs=1
    )[:, 1]

    predicted_classes = (probabilities >= 0.5).astype(int)

    auc = roc_auc_score(target, probabilities)
    accuracy = accuracy_score(target, predicted_classes)

    # Train the final model on all available historical records.
    model.fit(features, target)

    joblib.dump(model, MODEL_PATH)

    scores = []

    for index, probability in enumerate(probabilities):
        row = data.iloc[index]

        lead_id = row.get("Prospect ID")

        if pd.isna(lead_id) or not str(lead_id).strip():
            lead_id = row.get("Lead Number")

        if pd.isna(lead_id):
            continue

        score = round(float(probability) * 100, 2)

        scores.append({
            "id": str(lead_id).strip(),
            "propensityScore": score,
            "propensityBand": get_band(score)
        })

    return {
        "success": True,
        "modelVersion": "logistic-regression-v1",
        "totalTrainingRecords": int(len(data)),
        "evaluation": {
            "method": "5-fold out-of-fold evaluation",
            "rocAuc": round(float(auc) * 100, 2),
            "accuracy": round(float(accuracy) * 100, 2)
        },
        "scores": scores
    }


if __name__ == "__main__":
    try:
        if len(sys.argv) < 2 or sys.argv[1] != "train":
            raise ValueError(
                "Usage: python train_model.py train"
            )

        result = train_model()

        # Keep standard output as JSON so the Node.js backend can read it.
        print(json.dumps(result, allow_nan=False))

    except Exception as error:
        print(
            json.dumps({
                "success": False,
                "message": str(error)
            }),
            file=sys.stderr
        )
        sys.exit(1)
